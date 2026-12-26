<?php

namespace App\Models;

use App\Models\Concerns\SavesDatesInAppTimezone;
use App\Notifications\UserPasswordReset;
use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;

/** A gym User. Deleting the account keeps the row with no personal data and deleted_at set (D2). */
#[Fillable(['email', 'password', 'locale', 'current_session_id', 'last_signed_in_at', 'deleted_at'])]
#[Hidden(['password', 'remember_token', 'current_session_id'])]
class User extends Authenticatable
{
    /** @use HasFactory<UserFactory> */
    use HasFactory, Notifiable, SavesDatesInAppTimezone;

    public function activeAuthorizations(): Builder
    {
        return Authorization::query()->where('user_id', $this->id)->where('status', 'active')
            ->whereHas('academicTerm', fn (Builder $query) => $query->where('ends_on', '>=', today()->toDateString()));
    }

    /** The active authorization of the term that runs today, if any. */
    public function currentAuthorization(): ?Authorization
    {
        return Authorization::query()->select('authorizations.*')
            ->join('academic_terms', 'academic_terms.id', '=', 'authorizations.academic_term_id')
            ->where('authorizations.user_id', $this->id)->where('authorizations.status', 'active')
            ->where('academic_terms.starts_on', '<=', today()->toDateString())
            ->where('academic_terms.ends_on', '>=', today()->toDateString())
            ->orderByDesc('academic_terms.starts_on')->with('academicTerm')->first();
    }

    public function profile(): array
    {
        $authorization = $this->currentAuthorization();
        // Member or athlete comes from the current authorization, or else the latest of any term, so My account shows it with no active one.
        $accountType = Authorization::query()->join('academic_terms', 'academic_terms.id', '=', 'authorizations.academic_term_id')
            ->where('authorizations.user_id', $this->id)->orderByDesc('academic_terms.starts_on')
            ->orderByDesc('authorizations.id')->value('authorizations.type');

        // Only the account's own sign-in and /me send this, so the email is not masked (team, 2026-11-08).
        return [
            'name' => WaiverAcceptance::query()->where('user_id', $this->id)->value('full_name'),
            'email' => $this->email,
            'locale' => $this->locale,
            'account_type' => $authorization?->type ?? $accountType,
            'authorization' => $authorization === null ? null : ['type' => $authorization->type, 'term' => $authorization->academicTerm->name],
            // "Actualizar foto" (#24): what the next photo is for, and whether a new one waits for Staff (#178).
            'photo_update' => $this->photoUpdate($authorization),
            'new_photo_waiting' => $authorization?->new_photo_path !== null,
            // The term of a new term photo, which has no authorization yet; U-02 shows it.
            'photo_update_term' => $authorization === null ? ($this->newTermClaim()[1] ?? null)?->name : null,
            // A new photo gets a new address in Check In and My account, so the browser does not keep showing the old one.
            'photo_id' => ($path = $this->accountPhotoPath()) === null ? null : hash('sha256', $path),
            'updated_at' => now()->toISOString(),
        ];
    }

    /** The photo Check In and My account show, as UserAccountController::photo() serves it: the latest authorization's, unless Staff marked it pending. */
    private function accountPhotoPath(): ?string
    {
        $latest = Authorization::query()->where('user_id', $this->id)->orderByDesc('id')->first(['photo_path', 'photo_pending_at']);

        return $latest?->photo_pending_at === null ? $latest?->photo_path : null;
    }

    /**
     * What a new photo would do now: "term" claims the athlete's roster record for the new term (diagram 8), "required"
     * fills an authorization with no photo, "pending" replaces one Staff marked as not matching (REQ-F-94), null: none.
     */
    public function photoUpdate(?Authorization $current = null): ?string
    {
        $current ??= $this->currentAuthorization();
        if ($current !== null) {
            return match (true) {
                $current->photo_path === null => 'required',
                $current->photo_pending_at !== null => 'pending',
                default => null,
            };
        }

        return $this->newTermClaim() === null ? null : 'term';
    }

    /**
     * The roster record of the account's last athlete claim and today's term, when the record is still on the roster
     * and nobody claimed it this term (REG-10, E-69). A paid member in a new term renews instead (diagram 6).
     *
     * @return array{RosterRecord, AcademicTerm}|null
     */
    public function newTermClaim(bool $lock = false): ?array
    {
        $today = today()->toDateString();
        $term = AcademicTerm::query()->where('starts_on', '<=', $today)->where('ends_on', '>=', $today)->first();
        $recordId = Authorization::query()->join('academic_terms', 'academic_terms.id', '=', 'authorizations.academic_term_id')
            ->where('authorizations.user_id', $this->id)->where('authorizations.type', 'athlete')
            ->whereNotNull('authorizations.roster_record_id')
            ->orderByDesc('academic_terms.starts_on')->orderByDesc('authorizations.id')->value('authorizations.roster_record_id');
        if ($term === null || $recordId === null) {
            return null;
        }
        $record = RosterRecord::query()->whereKey($recordId)->whereNull('removed_at')
            ->when($lock, fn (Builder $query) => $query->lockForUpdate())->first();
        if ($record === null || Authorization::query()->where('roster_record_id', $record->id)->where('academic_term_id', $term->id)->exists()) {
            return null;
        }

        return [$record, $term];
    }

    public function sendPasswordResetNotification($token): void
    {
        $this->notify(new UserPasswordReset($token));
    }

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'last_signed_in_at' => 'datetime',
            'deleted_at' => 'datetime',
            'password' => 'hashed',
        ];
    }
}
