<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Exceptions\StoreSyncFailed;
use App\Models\Import;
use App\Models\StoreConnection;
use App\Services\AuditLog;
use App\Services\StoreSync;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * A-07 Store sync (REQ-F-99, #25): the last full sync with its counts and skipped orders, "Sync now", and the store's
 * read-only key. The key and secret go in and never come out: the answer shows only the last 7 characters of the key.
 */
class StoreSyncController extends Controller
{
    public function show(): JsonResponse
    {
        return $this->status();
    }

    public function sync(Request $request, StoreSync $sync): JsonResponse
    {
        try {
            $sync->run('sync_now', $request->user('staff'));
        } catch (StoreSyncFailed $failure) {
            throw $this->error($failure);
        }

        return $this->status();
    }

    /** Needs the Administrator's password; the new pair is tested against the store and saved only if it reads orders. */
    public function replaceKey(Request $request, StoreSync $sync, AuditLog $log): JsonResponse
    {
        $input = $request->validate([
            'current_password' => ['required', 'string', 'max:255', 'current_password:staff'],
            // WooCommerce keys are ck_ or cs_ and 40 hexadecimal characters.
            'consumer_key' => ['required', 'string', 'regex:/^ck_[a-f0-9]{40}$/D'],
            'consumer_secret' => ['required', 'string', 'regex:/^cs_[a-f0-9]{40}$/D'],
        ]);
        try {
            $sync->test($input['consumer_key'], $input['consumer_secret']);
        } catch (StoreSyncFailed $failure) {
            throw $this->error($failure);
        }

        DB::transaction(function () use ($input, $log, $request) {
            $connection = StoreConnection::query()->lockForUpdate()->first() ?? new StoreConnection;
            $before = $connection->exists ? ['key_last7' => $connection->key_last7] : null;
            $connection->forceFill([
                'consumer_key' => $input['consumer_key'], 'consumer_secret' => $input['consumer_secret'],
                'key_last7' => substr($input['consumer_key'], -7), 'saved_by' => $request->user('staff')->id, 'saved_at' => now(),
                'last_error' => null, 'last_error_at' => null,
            ])->save();
            $log->record('store_key.replace', $connection, $before, ['key_last7' => $connection->key_last7]);
        });

        return $this->status();
    }

    private function error(StoreSyncFailed $failure): ApiException
    {
        // Stable codes the PWA turns into plain words.
        return match ($failure->errorCode) {
            'store_sync_running' => new ApiException('store_sync_running', 409),
            'store_unreachable' => new ApiException('store_unreachable', 502),
            'store_not_configured' => new ApiException('store_not_configured', 422),
            'store_key_missing' => new ApiException('store_key_missing', 422),
            'store_key_unreadable' => new ApiException('store_key_unreadable', 422),
            'store_key_rejected' => new ApiException('store_key_rejected', 422),
            'store_key_no_read' => new ApiException('store_key_no_read', 422),
            default => new ApiException('store_owner_lost_rights', 422),
        };
    }

    private function status(): JsonResponse
    {
        $last = Import::query()->whereIn('file_name', ['scheduled', 'sync_now'])->latest('id')->first();
        $connection = StoreConnection::query()->with('savedBy')->first();

        return response()->json([
            'last_sync' => $last === null ? null : [
                'kind' => $last->file_name,
                'ran_at' => $last->created_at->toIso8601String(),
                'created' => $last->created_count,
                'updated' => $last->updated_count,
                'revoked' => $last->revoked_count,
                'skipped' => $last->skipped_count,
                'skipped_orders' => $last->result['skipped'] ?? [],
            ],
            'key' => $connection === null ? null : [
                'last7' => $connection->key_last7,
                'saved_by' => $connection->savedBy?->name,
                'saved_at' => $connection->saved_at->toIso8601String(),
            ],
            'last_error' => $connection?->last_error === null ? null : [
                'code' => $connection->last_error,
                'at' => $connection->last_error_at->toIso8601String(),
            ],
        ])->header('Cache-Control', 'no-store');
    }
}
