<?php

namespace App\Services;

use App\Models\Authorization;
use Closure;
use Illuminate\Support\Facades\DB;

/** "Liberar autorización" (A-09, REQ-F-74): deletes one authorization and queues its photo files. Shared by the screen and by a restore. */
class AuthorizationRelease
{
    /**
     * Deletes the row, then runs $audit with the row and the values it had, and queues its photo paths in
     * pending_photo_deletions. The caller holds the transaction and deletes the files once it has committed.
     *
     * @param  Closure(Authorization, array): mixed  $audit
     * @return list<string> the photo paths queued
     */
    public function release(Authorization $row, Closure $audit): array
    {
        $before = [
            'number' => $row->importedMembership->authorization_number, 'user_id' => $row->user_id,
            'term' => $row->academicTerm->name, 'status' => $row->status,
        ];
        $row->delete();
        $audit($row, $before);
        $photos = Authorization::photoPaths([$row]);
        if ($photos !== []) {
            DB::table('pending_photo_deletions')->insert(array_map(fn ($path) => ['path' => $path], $photos));
        }

        return $photos;
    }
}
