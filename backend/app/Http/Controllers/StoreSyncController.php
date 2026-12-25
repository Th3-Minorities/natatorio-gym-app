<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Exceptions\StoreSyncFailed;
use App\Models\AcademicTerm;
use App\Models\Authorization;
use App\Models\Import;
use App\Models\StoreConnection;
use App\Services\StoreSync;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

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
    public function replaceKey(Request $request, StoreSync $sync): JsonResponse
    {
        $input = $request->validate([
            'current_password' => ['required', 'string', 'max:255', 'current_password:staff'],
            ...StoreSync::KEY_RULES,
        ]);
        try {
            $sync->saveKey($input['consumer_key'], $input['consumer_secret'], $request->user('staff'));
        } catch (StoreSyncFailed $failure) {
            throw $this->error($failure);
        }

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
            'memberships' => $this->memberships(),
        ])->header('Cache-Control', 'no-store');
    }

    /**
     * The paid memberships of the current term that have an authorization (an order nobody has registered with has
     * none yet; a refund stays listed after its account is deleted). One query; the name is the buyer's, as the store gave it. A refund is a revoke whose reason
     * is `order refunded`, whether the sync wrote it or "Marcar reembolso" did (UserAccessController::revoke).
     *
     * @return array{active: int, revoked: int, rows: list<array<string, mixed>>}
     */
    private function memberships(): array
    {
        $term = AcademicTerm::current();
        $rows = $term === null ? collect() : Authorization::query()
            ->join('imported_memberships', 'imported_memberships.id', '=', 'authorizations.imported_membership_id')
            ->where('authorizations.type', 'paid')->where('authorizations.academic_term_id', $term->id)
            ->orderBy('imported_memberships.name')->orderBy('authorizations.id')
            ->get(['authorizations.id', 'authorizations.status', 'authorizations.reason', 'authorizations.updated_at',
                'imported_memberships.name', 'imported_memberships.authorization_number', 'imported_memberships.order_reference']);

        return [
            'active' => $rows->where('status', 'active')->count(),
            'revoked' => $rows->where('status', 'revoked')->count(),
            'rows' => $rows->map(fn ($row) => [
                'authorization_id' => $row->id,
                'name' => $row->name,
                'authorization_number' => $row->authorization_number,
                'order_reference' => $row->order_reference,
                'status' => $row->status,
                'refunded' => $row->status === 'revoked' && $row->reason === 'order refunded',
                'revoked_at' => $row->status === 'revoked' ? $row->updated_at->toIso8601String() : null,
            ])->values()->all(),
        ];
    }
}
