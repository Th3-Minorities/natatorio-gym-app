<?php

namespace App\Models;

use App\Models\Concerns\SavesDatesInAppTimezone;
use Database\Factories\AuthorizationFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A User's right to use the gym in one term: paid, athlete or manual (REQ-F-19). */
#[Fillable([
    'user_id', 'academic_term_id', 'type', 'status', 'imported_membership_id', 'roster_record_id',
    'photo_path', 'photo_pending_at', 'new_photo_path', 'created_account', 'member_group', 'reason',
])]
class Authorization extends Model
{
    /** @use HasFactory<AuthorizationFactory> */
    use HasFactory, SavesDatesInAppTimezone;

    protected function casts(): array
    {
        return ['photo_pending_at' => 'datetime', 'created_account' => 'boolean'];
    }

    /**
     * Every photo file the rows point to, the term photo and the one waiting for approval, each once. Whoever deletes
     * an authorization queues exactly these paths, so no file is left with nothing pointing to it.
     *
     * @param  iterable<Authorization>  $rows
     * @return list<string>
     */
    public static function photoPaths(iterable $rows): array
    {
        return collect($rows)->flatMap(fn (Authorization $row) => [$row->photo_path, $row->new_photo_path])
            ->filter()->unique()->values()->all();
    }

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return BelongsTo<AcademicTerm, $this> */
    public function academicTerm(): BelongsTo
    {
        return $this->belongsTo(AcademicTerm::class);
    }

    /** @return BelongsTo<ImportedMembership, $this> */
    public function importedMembership(): BelongsTo
    {
        return $this->belongsTo(ImportedMembership::class);
    }

    /** @return BelongsTo<RosterRecord, $this> */
    public function rosterRecord(): BelongsTo
    {
        return $this->belongsTo(RosterRecord::class);
    }
}
