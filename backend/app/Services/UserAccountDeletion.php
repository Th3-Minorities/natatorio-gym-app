<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Authorization;
use App\Models\EmailLink;
use App\Models\FacilitySession;
use App\Models\User;
use App\Models\WaiverAcceptance;
use Carbon\CarbonInterface;
use Closure;
use Illuminate\Support\Facades\DB;
use Throwable;

class UserAccountDeletion
{
    /** $whileLocked runs inside the same transaction once the account is anonymized, for an Administrator's audit entry. */
    public function delete(User $user, ?CarbonInterface $inactiveSince = null, ?Closure $whileLocked = null): void
    {
        $this->deleteFiles($this->anonymize($user, $inactiveSince, $whileLocked));
    }

    /**
     * Everything in delete() except the photo files: the data is erased and the photo paths are queued in
     * pending_photo_deletions, and the caller deletes the files once its transaction has committed. $ignoreActiveAccess
     * is for a restore, which deletes again an account its copy still has with active access: the person asked for the
     * deletion after the copy.
     *
     * @return list<string> the photo paths queued
     */
    public function anonymize(User $user, ?CarbonInterface $inactiveSince = null, ?Closure $whileLocked = null, bool $ignoreActiveAccess = false): array
    {
        return DB::transaction(function () use ($user, $inactiveSince, $whileLocked, $ignoreActiveAccess) {
            $user = User::query()->lockForUpdate()->findOrFail($user->id);
            if ($user->deleted_at !== null) {
                return [];
            }
            // Recheck after taking the same user lock as sign-in, before anonymizing the account.
            if ($inactiveSince !== null && (
                ($user->last_signed_in_at ?? $user->created_at)->gt($inactiveSince)
                || FacilitySession::query()->where('user_id', $user->id)->where('started_at', '>', $inactiveSince)->exists()
            )) {
                return [];
            }
            $authorizations = Authorization::query()->where('user_id', $user->id)->lockForUpdate()->get();
            if ($inactiveSince === null && ! $ignoreActiveAccess && $user->activeAuthorizations()->exists()) {
                throw new ApiException('user_authorization_active', 409);
            }
            $photos = Authorization::photoPaths($authorizations);
            if ($photos !== []) {
                DB::table('pending_photo_deletions')->insert(array_map(fn ($path) => ['path' => $path], $photos));
            }
            // A refund stays final (E-207): a revoked paid authorization keeps its order, so the number cannot be claimed
            // again and the refund still lists. Its photos go and its free-text reason, which may name the person, is dropped.
            $refunds = $authorizations->filter(fn (Authorization $row) => $row->type === 'paid' && $row->status === 'revoked');
            Authorization::query()->where('user_id', $user->id)->whereNotIn('id', $refunds->modelKeys())->delete();
            if ($refunds->isNotEmpty()) {
                // The kept rows move to an empty deleted account, and the visits forget them, so nothing links the person to the
                // order or its buyer's name and email. toBase() leaves updated_at alone: A-07 shows it as the refund date.
                $anonymous = User::query()->create(['deleted_at' => now()]);
                Authorization::query()->whereKey($refunds->modelKeys())->toBase()->update([
                    'user_id' => $anonymous->id, 'photo_path' => null, 'new_photo_path' => null, 'photo_pending_at' => null,
                    'reason' => DB::raw("CASE WHEN reason IN ('order refunded', 'order cancelled') THEN reason END"),
                ]);
                DB::table('facility_sessions')->whereIn('authorization_id', $refunds->modelKeys())->update(['authorization_id' => null]);
            }
            WaiverAcceptance::query()->where('user_id', $user->id)->delete();
            EmailLink::query()->where('user_id', $user->id)->delete();
            DB::table('password_reset_tokens')->whereRaw('lower(email) = lower(?)', [$user->email])->delete();
            app(UserSessions::class)->revoke($user);
            $user->forceFill([
                'email' => null, 'password' => null, 'locale' => null, 'current_session_id' => null,
                'remember_token' => null, 'last_signed_in_at' => null, 'deleted_at' => now(),
            ])->save();
            if ($whileLocked !== null) {
                $whileLocked();
            }

            return $photos;
        });
    }

    /** @param  list<string>  $photos */
    private function deleteFiles(array $photos): void
    {
        // Files are removed only once their database references have been committed.
        if ($photos !== []) {
            try {
                app(UserPhotoCleanup::class)->deletePending($photos);
            } catch (Throwable $error) {
                // The deletion is committed; the scheduler still has the paths.
                report($error);
            }
        }
    }
}
