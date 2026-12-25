<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Authorization;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Throwable;

class RegistrationPhoto
{
    /**
     * Removes a saved photo that no claim ended up using; the scheduler retries if the file stays. Static, so a test
     * that replaces save() still removes the files the real way.
     */
    public static function discard(string $path): void
    {
        DB::table('pending_photo_deletions')->insert(['path' => $path]);
        app(UserPhotoCleanup::class)->deletePending([$path]);
    }

    /**
     * E-135: the photo of a new term replaces the account's older photos. Call it inside the claim's transaction, then
     * pass the paths to deleteReleased() once it commits, so a rollback never loses a photo.
     *
     * @return list<string>
     */
    public static function releaseOlder(int $userId, int $keepAuthorizationId): array
    {
        $older = Authorization::query()->where('user_id', $userId)->whereKeyNot($keepAuthorizationId)
            ->where(fn ($query) => $query->whereNotNull('photo_path')->orWhereNotNull('new_photo_path'))
            ->lockForUpdate()->get(['id', 'photo_path', 'new_photo_path']);
        $paths = Authorization::photoPaths($older);
        if ($paths !== []) {
            Authorization::query()->whereKey($older->modelKeys())->update(['photo_path' => null, 'new_photo_path' => null]);
            DB::table('pending_photo_deletions')->insert(array_map(fn ($path) => ['path' => $path], $paths));
        }

        return $paths;
    }

    /** @param  list<string>  $paths */
    public static function deleteReleased(array $paths): void
    {
        if ($paths === []) {
            return;
        }
        try {
            app(UserPhotoCleanup::class)->deletePending($paths);
        } catch (Throwable $error) {
            // The paths stay queued for the next scheduler run.
            report($error);
        }
    }

    public function save(UploadedFile $file): string
    {
        // Fail closed on hosts without the native JPEG/PNG/HEIC decoder; never retain the original.
        if (! class_exists(\Imagick::class)) {
            throw new ApiException('registration_photo_conversion_unavailable', 503);
        }
        $image = new \Imagick;
        try {
            $image->setResourceLimit(\Imagick::RESOURCETYPE_MEMORY, 64 * 1024 * 1024);
            $image->setResourceLimit(\Imagick::RESOURCETYPE_MAP, 128 * 1024 * 1024);
            $image->readImage($file->getRealPath().'[0]');
            if (! in_array(strtoupper($image->getImageFormat()), ['JPEG', 'PNG', 'HEIC', 'HEIF'], true)) {
                throw new ApiException('registration_photo_invalid', 422);
            }
            // A phone photo does not fit in the limits above, so it is read from disk. scaleImage goes row by row and takes
            // about a second; turning it or thumbnailImage jump around the file and ran past PHP's 30 seconds.
            if (max($image->getImageWidth(), $image->getImageHeight()) > 1200) {
                $image->scaleImage(1200, 1200, true);
            }
            $image->autoOrient();
            $image->setImagePage(0, 0, 0, 0);
            $image->setImageBackgroundColor('white');
            $flat = $image->mergeImageLayers(\Imagick::LAYERMETHOD_FLATTEN);
            $image->clear();
            $image = $flat;
            $image->stripImage();
            $image->setImageFormat('jpeg');
            for ($quality = 85; $quality >= 25; $quality -= 10) {
                $image->setImageCompressionQuality($quality);
                $jpeg = $image->getImageBlob();
                if (strlen($jpeg) <= 512 * 1024) {
                    break;
                }
            }
            while (strlen($jpeg) > 512 * 1024 && max($image->getImageWidth(), $image->getImageHeight()) > 1) {
                $image->thumbnailImage(
                    max(1, intdiv($image->getImageWidth(), 2)),
                    max(1, intdiv($image->getImageHeight(), 2)),
                    true,
                );
                $jpeg = $image->getImageBlob();
            }
            if (strlen($jpeg) > 512 * 1024) {
                throw new ApiException('registration_photo_invalid', 422);
            }
            $path = 'photos/'.Str::uuid().'.jpg';
            if (! Storage::disk('local')->put($path, $jpeg, ['visibility' => 'private'])) {
                throw new ApiException('registration_photo_failed', 422);
            }

            return $path;
        } catch (Throwable $error) {
            if (isset($path)) {
                DB::table('pending_photo_deletions')->insert(['path' => $path]);
                app(UserPhotoCleanup::class)->deletePending([$path]);
            }
            if ($error instanceof ApiException) {
                throw $error;
            }
            report($error);
            throw new ApiException('registration_photo_failed', 422);
        } finally {
            $image->clear();
        }
    }
}
