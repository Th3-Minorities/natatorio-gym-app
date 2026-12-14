<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\Authorization;
use App\Services\AuditLog;
use App\Services\UserAccountDeletion;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;

class UserAccountController extends Controller
{
    public function me(Request $request): JsonResponse
    {
        $user = $request->user('web');

        return response()->json($user->profile());
    }

    public function photo(Request $request): StreamedResponse
    {
        $current = Authorization::query()->where('user_id', $request->user('web')->id)
            ->orderByDesc('id')->first(['photo_path', 'new_photo_path', 'photo_pending_at']);
        // A photo Staff marked pending no longer shows the person; only the new one they sent, asked for by U-02's waiting screen.
        $path = $current?->photo_pending_at === null ? $current?->photo_path : ($request->boolean('sent') ? $current->new_photo_path : null);
        if (! $path || ! Storage::disk('local')->exists($path)) {
            throw new ApiException('not_found', 404);
        }

        return Storage::disk('local')->response($path, null, ['Cache-Control' => 'private, no-store']);
    }

    public function locale(Request $request): JsonResponse
    {
        $input = $request->validate(['locale' => ['required', 'string', 'in:es,en']]);
        $request->user('web')->update($input);

        return $this->me($request);
    }

    public function delete(Request $request): Response
    {
        // The entry names the account and nothing else, so a restore can delete it again without keeping its data.
        $user = $request->user('web');
        app(UserAccountDeletion::class)->delete($user, whileLocked: fn () => app(AuditLog::class)->recordSystem('user.delete', $user));
        Auth::guard('web')->logoutCurrentDevice();
        $request->session()->forget('user_session_id');
        $request->session()->regenerate(destroy: true);
        $request->session()->regenerateToken();

        return response()->noContent();
    }
}
