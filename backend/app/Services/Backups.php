<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Authorization;
use App\Models\EmailLink;
use App\Models\RosterRecord;
use App\Models\StaffAccount;
use App\Models\User;
use App\Support\Answers;
use App\Support\SafeCsv;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Process;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

/**
 * A-16 backups (#86). A backup is one tar file in config('backups.path') with a pg_dump of the database (one
 * consistent snapshot) and the photos folder. The folder is the list: no table, so a restore never loses it.
 * Its state.json keeps the last failed backup and the last restore result; the "running" file marks a backup or a
 * restore in progress (which one, and the copy's name for a restore), for the app and the scheduler alike.
 * Each copy is stored encrypted with the app key (APP_KEY), in the same openssl enc format as the download, so a copy
 * read off the disk is useless without the key. By hand: openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256
 * -pass env:APP_KEY -in backup-....tar -out plain.tar. A copy made before this, a plain tar, still restores and downloads.
 */
class Backups
{
    /** The copies kept on the server; older ones are deleted after each new one. */
    public const KEEP = 2;

    /** Automatic backups run every 14 days at this hour, Puerto Rico time. */
    public const EVERY_DAYS = 14;

    public const HOUR = 2;

    /** The pattern of a backup's file name, also the route parameter. */
    public const NAME_PATTERN = 'backup-\d{4}-\d{2}-\d{2}-\d{6}\.tar';

    /** Safety copies (the present data, kept while a restore runs) older than this many days are deleted every day. */
    public const SAFETY_DAYS = 28;

    /** The code of the exception that says the old photos could not be put back and are still in .old-<stamp>. */
    private const PHOTOS_LEFT_BEHIND = 41;

    /** openssl enc's PBKDF2 iterations for the encrypted download and the stored copy. */
    public const ITERATIONS = 600000;

    /** A "running" mark older than this was left by a process that died. */
    private const STALE_HOURS = 6;

    public function folder(): string
    {
        $folder = rtrim(config('backups.path'), '/');
        File::ensureDirectoryExists($folder);

        return $folder;
    }

    /** @return list<array{name: string, created_at: Carbon, size: int}> newest first */
    public function list(): array
    {
        $backups = [];
        foreach (File::files($this->folder()) as $file) {
            if (preg_match('/^backup-(\d{4}-\d{2}-\d{2}-\d{6})\.tar$/', $file->getFilename(), $match)) {
                $backups[] = [
                    'name' => $file->getFilename(),
                    'created_at' => Carbon::createFromFormat('Y-m-d-His', $match[1]),
                    'size' => $file->getSize(),
                ];
            }
        }
        usort($backups, fn ($a, $b) => strcmp($b['name'], $a['name']));

        return $backups;
    }

    /** The full path of a copy on the server, or 404. */
    public function path(string $name): string
    {
        $path = $this->folder().'/'.$name;
        if (! preg_match('/^'.self::NAME_PATTERN.'$/', $name) || ! is_file($path)) {
            throw new ApiException('backup_not_found', 404);
        }

        return $path;
    }

    public function running(): bool
    {
        $mark = $this->folder().'/running';

        return is_file($mark) && filemtime($mark) > time() - self::STALE_HOURS * 3600;
    }

    /**
     * What the "running" mark says runs: a "backup" or a "restore" with the copy's name, or nulls when unreadable.
     *
     * @return array{kind: string|null, name: string|null}
     */
    public function job(): array
    {
        $mark = json_decode((string) @file_get_contents($this->folder().'/running'), true);

        return [
            'kind' => is_array($mark) && is_string($mark['kind'] ?? null) ? $mark['kind'] : null,
            'name' => is_array($mark) && is_string($mark['name'] ?? null) ? $mark['name'] : null,
        ];
    }

    /** Claims the "running" mark for a "backup" or a "restore" of the copy $name, or 409 while another runs. */
    public function start(string $kind, ?string $name = null): void
    {
        $mark = $this->folder().'/running';
        if (is_file($mark) && ! $this->running()) {
            @unlink($mark);
        }
        // 'x' creates the file only if it is not there, in one step, so two requests cannot both start.
        $handle = @fopen($mark, 'x');
        if ($handle === false) {
            throw new ApiException('backup_running', 409);
        }
        fwrite($handle, json_encode(['kind' => $kind, 'name' => $name]));
        fclose($handle);
    }

    public function finish(): void
    {
        @unlink($this->folder().'/running');
    }

    /** @return array{failed_backup_at?: string|null, last_restore?: array{name: string, ok: bool, at: string, audit_csv: string|null, staff_deactivated: list<string>, staff_password_reset: list<string>, staff_role_removed: list<string>, staff_role_given?: list<string>, users_deleted?: list<int>, authorizations_revoked?: list<int>, athletes_withdrawn?: list<int>, authorizations_released?: list<int>, prune_ok?: bool|null, rolled_back?: bool|null}|null, safety_copy?: string|null} */
    public function state(): array
    {
        $file = $this->folder().'/state.json';

        return is_file($file) ? (json_decode((string) file_get_contents($file), true) ?: []) : [];
    }

    /** Written to a temporary file first and renamed, so a full disk or a kill never leaves half a state.json. */
    private function saveState(array $changes): void
    {
        $file = $this->folder().'/state.json';
        $temporary = $file.'.'.uniqid('tmp');
        try {
            file_put_contents($temporary, json_encode([...$this->state(), ...$changes]));
            rename($temporary, $file);
        } catch (Throwable $e) {
            @unlink($temporary);
            throw $e;
        }
    }

    /** For the failure paths: a state that cannot be written is reported and never replaces the exception being handled. */
    private function tryToSaveState(array $changes): void
    {
        try {
            $this->saveState($changes);
        } catch (Throwable $e) {
            report($e);
        }
    }

    /**
     * $auditCsv: the file with the audit entries made after the copy, so it can be found (see exportAuditAfter).
     * $redone: the emails of the accounts deactivated again, of those that need a new password and of those that lost the
     * Administrator role again and of those that got it again (redoStaffChanges). $redone also has the ids of the User
     * accounts deleted again, of the authorizations revoked again, of the athletes withdrawn again and of the
     * authorizations released again (redoUserChanges): ids only, a deleted account has no name.
     * $pruneOk: false when the restore worked but the five-year cleanup after it failed (pruneAgain), so the result
     * does not say the restore failed. null when the restore failed: the cleanup did not run.
     * $rolledBack: for a failed restore, whether the database and the photos went back to what they were (true), could
     * not (false: the safety copy named in state.json's safety_copy holds the present data, and the app stays in
     * maintenance) or nothing to put back (null, and the key is left out): either the database never changed, or the
     * failure came after the photo swap, when the copy is already in place. The screen shows the same failure for all three.
     *
     * @param  array<string, list<string>|list<int>>  $redone
     */
    private function recordRestore(string $name, bool $ok, ?string $auditCsv, array $redone, ?bool $pruneOk, ?bool $rolledBack = null): void
    {
        $changes = ['last_restore' => ['name' => $name, 'ok' => $ok, 'prune_ok' => $pruneOk, 'at' => Carbon::now()->toISOString(), 'audit_csv' => $auditCsv, ...$redone, ...($rolledBack === null ? [] : ['rolled_back' => $rolledBack])]];
        $ok ? $this->saveState($changes) : $this->tryToSaveState($changes);
    }

    /** The next automatic backup: 14 days after the day of the last one, at 2:00, and never in the past. */
    public function nextAutomatic(): Carbon
    {
        $now = Carbon::now();
        $soonest = $now->copy()->setTime(self::HOUR, 0);
        if ($soonest->lessThanOrEqualTo($now)) {
            $soonest->addDay();
        }
        $latest = $this->list()[0]['created_at'] ?? null;
        $due = $latest?->copy()->startOfDay()->addDays(self::EVERY_DAYS)->setTime(self::HOUR, 0);

        return $due !== null && $due->greaterThan($soonest) ? $due : $soonest;
    }

    /** The scheduler calls this every day at 2:00; it backs up only when 14 days have passed. */
    public function runIfDue(AuditLog $log): void
    {
        $latest = $this->list()[0]['created_at'] ?? null;
        if ($latest !== null && Carbon::now()->startOfDay()->lessThan($latest->copy()->startOfDay()->addDays(self::EVERY_DAYS))) {
            return;
        }
        try {
            $this->start('backup');
        } catch (ApiException) {
            return;
        }
        try {
            $log->recordSystem('backup.create', after: ['name' => $this->create()]);
        } catch (Throwable $e) {
            report($e);
            $log->recordSystem('backup.failed');
        } finally {
            $this->finish();
        }
    }

    /** Makes a new copy and deletes the ones past KEEP. The caller holds the "running" mark. */
    public function create(): string
    {
        $folder = $this->folder();
        $stamp = Carbon::now()->format('Y-m-d-His');
        $name = "backup-{$stamp}.tar";
        $work = "{$folder}/work-{$stamp}";
        $partial = "{$folder}/{$name}.partial";
        File::ensureDirectoryExists($work);
        Storage::disk('local')->makeDirectory('photos');

        try {
            // pg_dump reads the whole database in one snapshot, so the copy is consistent while the gym works.
            $this->run(['pg_dump', '--format=custom', "--file={$work}/database.dump", ...$this->connection()]);
            $this->run(['tar', '--create', "--file={$work}/plain.tar", "--directory={$work}", 'database.dump',
                '--directory='.Storage::disk('local')->path(''), 'photos']);
            $out = fopen($partial, 'wb');
            try {
                $this->writeEncrypted("{$work}/plain.tar", $this->atRestKey(), $out);
            } finally {
                fclose($out);
            }
            if (! rename($partial, "{$folder}/{$name}")) {
                throw new RuntimeException('The backup file was not written.');
            }
        } catch (Throwable $e) {
            @unlink($partial);
            $this->saveState(['failed_backup_at' => Carbon::now()->toISOString()]);
            throw $e;
        } finally {
            File::deleteDirectory($work);
        }

        $this->saveState(['failed_backup_at' => null]);
        foreach (array_slice($this->list(), self::KEEP) as $old) {
            @unlink("{$folder}/{$old['name']}");
        }

        return $name;
    }

    /**
     * Replaces the database and the photos with a copy on the server. The app is in maintenance meanwhile and goes
     * back to what it was whatever happens. Before anything changes, the audit entries made after the copy are saved
     * to a CSV in the backup folder (exportAuditAfter), because the restore brings the audit log back to the copy's
     * state like every other table. The present database is dumped first, before anything changes, and the dump is kept
     * encrypted in safety-<stamp>.dump.enc (keepSafetyCopy) and named in state.json: a dump that cannot be written or
     * encrypted (no disk space) fails the restore with the database untouched. The copy loads in one transaction
     * (loadDump), so a failed load leaves the database as it was. A failure after the load and before the copy's photos
     * are in place (the redo steps, migrate, the photo swap) loads the safety copy back (rollBack) and rethrows, so a
     * failed restore never loses the present data. After the photos are swapped the database and the photos are the
     * copy's and agree, so nothing is rolled back then, and the safety copy is deleted. A roll back also brings back the
     * sessions, reset links and the cache the dump held, except the cache locks: the restore changed nothing, so nobody
     * is signed out for it. If the roll back fails, or the old photos cannot be put back, the safety copy stays, the app
     * stays in maintenance (the database and the photos do not match, or the database is the copy's) and the log names the
     * file and the command that puts it all back: `php artisan backups:recover` (recover). The same stay applies when the
     * load fails and the public schema cannot be read afterwards to tell whether it went in (schemaOid). Daily,
     * deleteOldSafetyCopies removes the ones older than SAFETY_DAYS, never the one a failed roll back is waiting for.
     * Nobody stays signed in after a restore that worked: the restored sessions, member remember tokens, password reset links and cache are emptied right after the dump loads, so after a break-in the attacker's
     * session does not come back with the copy. Staff deactivations, password resets and Administrator roles given or taken away
     * after the copy are redone (redoStaffChanges). So are the User account deletions, the authorizations revoked, the
     * athletes withdrawn from the roster and the authorization numbers released after the copy, and the five-year cleanup
     * runs again at the end (redoUserChanges, pruneAgain), so a restore never gives back data a person asked to delete or
     * access that was taken away. If that redo fails it migrates and tries once more. The result, with the CSV's name and those accounts, is saved in state.json. When only
     * that last cleanup fails, the restore is done: the result says ok with prune_ok false, and this returns false.
     *
     * @return bool whether the five-year cleanup after the restore worked
     */
    public function restore(string $name): bool
    {
        $path = $this->path($name);
        $stamp = Carbon::now()->format('Y-m-d-His');
        $work = $this->folder()."/restore-{$stamp}";
        $root = rtrim(Storage::disk('local')->path(''), '/');
        // Inside the photos volume, so the new folder moves into place with a rename.
        $incoming = "{$root}/.restore-{$stamp}";
        File::ensureDirectoryExists($work);
        File::ensureDirectoryExists($incoming);

        $safetyName = null;
        $loaded = false;
        $swapped = false;
        $unsure = false;
        $stayDown = false;
        $auditCsv = null;
        $none = ['staff_deactivated' => [], 'staff_password_reset' => [], 'staff_role_removed' => [], 'staff_role_given' => [],
            'users_deleted' => [], 'authorizations_revoked' => [], 'athletes_withdrawn' => [], 'authorizations_released' => []];
        $redone = $none;
        $wasDown = app()->isDownForMaintenance();
        Artisan::call('down');
        try {
            $auditCsv = $this->exportAuditAfter($name, $stamp);
            $staffChanges = $this->staffChangesAfter($name);
            $userChanges = $this->userChangesAfter($name);
            $tar = "{$work}/plain.tar";
            $this->decryptTo($path, $tar);
            $this->run(['tar', '--extract', "--file={$tar}", "--directory={$work}", 'database.dump']);
            $this->run(['tar', '--extract', "--file={$tar}", "--directory={$incoming}", 'photos']);
            File::delete($tar);
            File::ensureDirectoryExists("{$incoming}/photos");
            // The way back, encrypted and named in state.json before the database is touched: if any of that fails,
            // nothing has changed, and a killed process leaves a file that can be found.
            $this->run(['pg_dump', '--format=custom', "--file={$work}/current.dump", ...$this->connection()]);
            $safetyName = $this->keepSafetyCopy("{$work}/current.dump", $stamp);
            $this->saveState(['safety_copy' => $safetyName]);
            $schemaBefore = $this->schemaOid();
            try {
                $this->loadDump("{$work}/database.dump", "{$work}/database.sql");
            } catch (Throwable $e) {
                // psql can fail after its COMMIT went in (the connection drops on the way out), so the failure alone does not say
                // the database is as it was: the load recreates the schema, so a new oid means it went in.
                $schemaAfter = $this->schemaOid();
                $unsure = $schemaBefore === null || $schemaAfter === null;
                $loaded = ! $unsure && $schemaAfter !== $schemaBefore;
                throw $e;
            }
            // From here the database is the copy's: a failed load above left it as it was and needs no roll back.
            $loaded = true;
            // Right after the dump loads and before migrate, so a failed migration never leaves restored sessions alive.
            // Members sign in with "remember me", so their remember tokens and current sessions go too. Staff accounts
            // have no remember token: their sign-in lives only in sign_in_sessions. The password reset links of the
            // copy go as well, so nobody keeps an account state from after the copy. The Administrator who restored is
            // signed out too: the Respaldos screen shows the confirmation on the first refused check, then the usual
            // signed-out flow (Backups.tsx).
            DB::table('sign_in_sessions')->delete();
            DB::table('password_reset_tokens')->delete();
            DB::table('staff_password_reset_tokens')->delete();
            DB::table('cache')->delete();
            DB::table('cache_locks')->delete();
            DB::table('users')->update(['remember_token' => null, 'current_session_id' => null]);
            Cache::flush();
            Answers::store()->flush();
            // Also before migrate, so a failed migration never gives back access that was taken away after the copy.
            // All or none, so the lists saved in state.json always match what was changed.
            $redo = fn () => DB::transaction(fn () => [...$this->redoStaffChanges($name, $staffChanges), ...$this->redoUserChanges($name, $userChanges)]);
            try {
                $redone = $redo();
            } catch (Throwable $e) {
                // The copy may come from before a migration that the redo needs: migrate, then try once more.
                try {
                    $this->migrateAfterRestore();
                } catch (Throwable $migration) {
                    report($migration);
                    throw $e;
                }
                $redone = $redo();
            }
            // The copy may come from before a migration that has run since.
            $this->migrateAfterRestore();

            $this->swapPhotos($root, $incoming, $stamp);
            $swapped = true;
            // The copy is in place and nothing will go back any more.
            $this->dropSafetyCopy($safetyName);
            // Only now: a kill before the safety copy is dropped leaves the old photos for recover(), which puts them
            // back with the present database.
            try {
                File::deleteDirectory("{$root}/.old-{$stamp}");
            } catch (Throwable $e) {
                report($e);
            }
            // The photos of the deleted accounts are in the copy's folder, so their files go now that it is in place.
            app(UserPhotoCleanup::class)->deletePending();
            // The database and the photos are restored by now, so a failed cleanup does not make the restore a failure.
            [$pruned, $pruneOk] = $this->pruneAgain($name);
            $redone['users_deleted'] = [...$redone['users_deleted'], ...$pruned];
            $this->recordRestore($name, true, $auditCsv, $redone, $pruneOk);

            return $pruneOk;
        } catch (Throwable $e) {
            // The load committed and the photos are not the copy's yet: the database goes back to what it was.
            $rolledBack = null;
            if ($unsure) {
                // Not known whether the copy loaded: the safety copy stays and nothing else touches the database.
                $rolledBack = false;
                $stayDown = true;
                Log::critical("The restore failed and it could not be read whether the copy loaded. The data from before it is in {$safetyName} in the backup folder, and the app stays in maintenance. Run `php artisan backups:recover` to put it back.");
            } elseif ($loaded && ! $swapped) {
                $databaseBack = $this->rollBack($safetyName, $work);
                // The old photos that could not be moved back are still in .old-<stamp>: not a good roll back either.
                $rolledBack = $databaseBack && $e->getCode() !== self::PHOTOS_LEFT_BEHIND;
                $stayDown = ! $rolledBack;
                if ($databaseBack && ! $rolledBack) {
                    Log::critical("The restore failed and the old photos could not be put back: they are in .old-{$stamp} in the photos folder. The data from before it is in {$safetyName} in the backup folder, and the app stays in maintenance. Run `php artisan backups:recover` to put it back.");
                }
                if ($rolledBack) {
                    // What this restore redid went back with the database.
                    $redone = $none;
                }
            }
            // The safety copy is only needed while the database may still have to go back.
            if ($safetyName !== null && $rolledBack !== false) {
                $this->dropSafetyCopy($safetyName);
            }
            $this->recordRestore($name, false, $auditCsv, $redone, null, $rolledBack);
            throw $e;
        } finally {
            // Each on its own: a folder that cannot be deleted must not hide the exception being handled or keep the app down.
            foreach ([$work, $incoming] as $folder) {
                try {
                    File::deleteDirectory($folder);
                } catch (Throwable $e) {
                    report($e);
                }
            }
            if (! $wasDown && ! $stayDown) {
                Artisan::call('up');
            }
        }
    }

    /**
     * Makes the database exactly the copy. pg_restore --clean only drops what the copy has, so a table that exists now
     * and not in the copy stayed behind (and collided with the copy's foreign keys, or with migrate later). So the
     * copy becomes plain SQL in a file (a failed or damaged dump stops here, before the database is touched) and psql
     * runs it in one transaction after dropping the public schema: a failure anywhere rolls the drop back too. The
     * schema takes the extensions with it; the copy creates btree_gist again (a trusted extension, so the database
     * owner may). The schema gets back the owner and grants of a new database.
     */
    private function loadDump(string $dump, string $sql): void
    {
        $this->run(['pg_restore', '--no-owner', '--no-privileges', "--file={$sql}", $dump]);
        File::delete($dump);
        try {
            $this->run(['psql', '--no-psqlrc', '--quiet', '--set=ON_ERROR_STOP=1', '--single-transaction', ...$this->connection(),
                '--command=SET lock_timeout = \'60s\'; DROP SCHEMA public CASCADE; CREATE SCHEMA public;'
                    .' ALTER SCHEMA public OWNER TO pg_database_owner; GRANT USAGE ON SCHEMA public TO PUBLIC;'
                    ." COMMENT ON SCHEMA public IS 'standard public schema'",
                "--file={$sql}"]);
        } finally {
            // The SQL is as big as the database: free the disk for the next step.
            File::delete($sql);
        }
    }

    protected function oidLockTimeout(): string
    {
        return '60s';
    }

    /**
     * The oid of the public schema, or null when it cannot be read. On a connection of its own: the default one may
     * have died with the load, and purging it would end a transaction the caller holds.
     */
    protected function schemaOid(): ?int
    {
        $name = 'backups-schema-oid';
        try {
            $connection = DB::connectUsing($name, config('database.connections.'.config('database.default')), true);
            // The load's transaction holds a lock on the tables it drops until its COMMIT is done, and the oid alone
            // can still be the old one before that: reading a table waits for it (a timeout means unreadable).
            $connection->statement("SET lock_timeout = '{$this->oidLockTimeout()}'");
            $connection->selectOne('SELECT 1 FROM public.migrations LIMIT 1');
            $row = $connection->selectOne("SELECT 'public'::regnamespace::oid AS oid");

            return $row === null ? null : (int) $row->oid;
        } catch (Throwable $e) {
            report($e);

            return null;
        } finally {
            DB::purge($name);
        }
    }

    /**
     * Encrypts the dump of the present data with the app key, in the format of the stored copies, into
     * safety-<stamp>.dump.enc in the backup folder, and deletes the plain dump. Throws, with no half file left, when it
     * cannot (a full disk).
     */
    private function keepSafetyCopy(string $plain, string $stamp): string
    {
        $name = "safety-{$stamp}.dump.enc";
        $partial = $this->folder()."/{$name}.partial";
        try {
            $out = fopen($partial, 'wb');
            if ($out === false) {
                throw new RuntimeException('The safety copy of the present data could not be written.');
            }
            try {
                $this->writeEncrypted($plain, $this->atRestKey(), $out);
            } finally {
                fclose($out);
            }
            if (! rename($partial, $this->folder()."/{$name}")) {
                throw new RuntimeException('The safety copy of the present data could not be written.');
            }
        } catch (Throwable $e) {
            @unlink($partial);
            throw $e;
        }
        File::delete($plain);

        return $name;
    }

    /** Deletes the safety copy and its mention in state.json. A failure is reported and never stops the caller. */
    private function dropSafetyCopy(?string $name): void
    {
        if ($name === null) {
            return;
        }
        try {
            @unlink($this->folder()."/{$name}");
            if (($this->state()['safety_copy'] ?? null) === $name) {
                $this->saveState(['safety_copy' => null]);
            }
        } catch (Throwable $e) {
            report($e);
        }
    }

    /**
     * Deletes the safety copies older than SAFETY_DAYS (a restore that could not roll back leaves one, and it holds
     * personal data) and clears state.json's mention of one that is gone. The scheduler calls it every day.
     */
    public function deleteOldSafetyCopies(): void
    {
        // The one a failed roll back is waiting for is the only copy of the present data: it stays however old it is.
        $waiting = ($this->state()['last_restore']['rolled_back'] ?? null) === false ? ($this->state()['safety_copy'] ?? null) : null;
        foreach (File::glob($this->folder().'/safety-*.dump.enc*') as $file) {
            if (basename($file) !== $waiting && filemtime($file) < Carbon::now()->subDays(self::SAFETY_DAYS)->getTimestamp()) {
                @unlink($file);
            }
        }
        $named = $this->state()['safety_copy'] ?? null;
        if ($named !== null && ! is_file($this->folder()."/{$named}")) {
            $this->saveState(['safety_copy' => null]);
        }
    }

    /**
     * Deletes what a killed backup or restore left behind, once it is a day old: the work-*, restore-* and recover-*
     * folders (the database, unencrypted), the .restore-* photo folders (the copy's) and, when no safety copy is waiting, the
     * .old-* photo folders (the present photos, which a failed roll back needs). Does nothing while a backup or a restore runs: the "running" mark is their lock.
     * The scheduler calls it every day.
     */
    public function deleteLeftovers(): void
    {
        if ($this->running()) {
            return;
        }
        $root = rtrim(Storage::disk('local')->path(''), '/');
        // .restore-* holds the copy's photos, never the present ones, so it goes whether or not a safety copy waits.
        $folders = [...File::glob($this->folder().'/work-*', GLOB_ONLYDIR), ...File::glob($this->folder().'/restore-*', GLOB_ONLYDIR),
            ...File::glob($this->folder().'/recover-*', GLOB_ONLYDIR), ...File::glob($root.'/.restore-*', GLOB_ONLYDIR)];
        if (($this->state()['safety_copy'] ?? null) === null) {
            $folders = [...$folders, ...File::glob($root.'/.old-*', GLOB_ONLYDIR)];
        }
        foreach ($folders as $folder) {
            if (filemtime($folder) < Carbon::now()->subDay()->getTimestamp()) {
                try {
                    File::deleteDirectory($folder);
                } catch (Throwable $e) {
                    report($e);
                }
            }
        }
    }

    /** Decrypts the safety copy and loads it over the database; throws when it cannot. */
    private function loadSafetyCopy(string $safetyName, string $work): void
    {
        $this->decryptTo($this->folder()."/{$safetyName}", "{$work}/current.dump");
        $this->loadDump("{$work}/current.dump", "{$work}/current.sql");
        try {
            DB::table('cache_locks')->delete();
        } catch (Throwable $e) {
            report($e);
        }
    }

    /**
     * The safety copy a failed roll back left, named in state.json, and when it was made. Throws, with a plain message
     * and nothing changed, when a backup or restore runs, when none is waiting, or when the app is open.
     *
     * @return array{name: string, at: Carbon}
     */
    public function waitingSafetyCopy(): array
    {
        if ($this->running()) {
            throw new RuntimeException('A backup or a restore is running. A "running" mark left by a killed one counts as dead after '.self::STALE_HOURS.' hours. If the container restarted after the restore began, delete the file '.$this->folder().'/running (the path inside the app\'s container).');
        }
        $name = $this->state()['safety_copy'] ?? null;
        if (! is_string($name) || ! preg_match('/^safety-(\d{4}-\d{2}-\d{2}-\d{6})\.dump\.enc$/', $name, $stamp) || ! is_file($this->folder()."/{$name}")) {
            throw new RuntimeException('No safety copy is waiting: state.json names none, or its file is gone. If the app is still in maintenance, run `php artisan up`.');
        }
        // An open app has taken new data since the restore failed, and the safety copy would delete it.
        if (! app()->isDownForMaintenance()) {
            throw new RuntimeException('The app is not in maintenance, so people may have entered data since the restore failed: loading the safety copy would delete it.');
        }

        return ['name' => $name, 'at' => Carbon::createFromFormat('Y-m-d-His', $stamp[1])];
    }

    /**
     * Puts the present data back from the safety copy a failed roll back left: loads it, moves the photos of
     * .old-<stamp> back (the stamp is the restore's, and the safety copy's), records the roll back, deletes the safety
     * copy and opens the app. Any failure throws and leaves the safety copy and the maintenance mode; running it again
     * is safe. The app comes back only when everything worked. Holds the "running" mark meanwhile. The safety copy goes
     * last, after `up`: a kill before that leaves it, and the next run finds the app open and refuses.
     */
    public function recover(): void
    {
        $copy = $this->waitingSafetyCopy();
        $stamp = $copy['at']->format('Y-m-d-His');
        $root = rtrim(Storage::disk('local')->path(''), '/');
        $work = $this->folder()."/recover-{$stamp}";
        $this->start('restore');
        File::ensureDirectoryExists($work);
        try {
            $this->loadSafetyCopy($copy['name'], $work);
            if (is_dir("{$root}/.old-{$stamp}")) {
                // The copy's photos (a restore killed after its swap) are set aside, the daily cleanup removes them.
                if (is_dir("{$root}/photos")) {
                    $this->move("{$root}/photos", "{$root}/.restore-{$stamp}-".uniqid());
                }
                $this->move("{$root}/.old-{$stamp}", "{$root}/photos");
            }
            $last = $this->state()['last_restore'] ?? null;
            // What the failed restore redid went back with the database.
            $this->saveState($last === null ? [] : ['last_restore' => [...array_map(fn ($value) => is_array($value) ? [] : $value, $last), 'rolled_back' => true]]);
            if (Artisan::call('up') !== 0) {
                throw new RuntimeException('artisan failed: up did not return 0.');
            }
            $this->dropSafetyCopy($copy['name']);
        } finally {
            try {
                File::deleteDirectory($work);
            } catch (Throwable $e) {
                report($e);
            }
            $this->finish();
        }
    }

    /**
     * Loads the safety copy back, so the database is what it was before the restore, and returns whether it worked.
     * When it does not, the safety copy stays where it is, state.json names it and the log says so; both failures are
     * reported. The cache locks are emptied: a lock that a job held when the dump was made would block that job after
     * the load.
     */
    private function rollBack(string $safetyName, string $work): bool
    {
        try {
            $this->loadSafetyCopy($safetyName, $work);

            return true;
        } catch (Throwable $rollback) {
            report($rollback);
            Log::critical("The restore failed and the database could not be put back. The data from before it is in {$safetyName} in the backup folder, and the app stays in maintenance. Run `php artisan backups:recover` to put it back.");

            return false;
        }
    }

    private function migrateAfterRestore(): void
    {
        if (Artisan::call('migrate', ['--force' => true]) !== 0) {
            throw new RuntimeException('The migrations failed after the restore: '.Artisan::output());
        }
    }

    /**
     * Writes every audit entry made after the copy to audit-after-<copy stamp>-restored-<now>.csv in the backup
     * folder, with all the columns, and returns the file's name. The restore removes those entries from the database;
     * the file is outside it, so it survives. A cell that starts like a formula gets a leading quote, because the
     * user agent comes from the browser and the file is opened in a spreadsheet.
     */
    private function exportAuditAfter(string $name, string $restoredAt): string
    {
        preg_match('/^backup-(\d{4}-\d{2}-\d{2}-\d{6})\.tar$/', $name, $match);
        $file = "audit-after-{$match[1]}-restored-{$restoredAt}.csv";
        $partial = $this->folder()."/{$file}.partial";
        $copyTime = $this->copyTime($name);

        $out = fopen($partial, 'wb');
        try {
            SafeCsv::put($out, Schema::getColumnListing('audit_log_entries'));
            foreach (DB::table('audit_log_entries')->where('occurred_at', '>', $copyTime->toIso8601String())->orderBy('id')->cursor() as $row) {
                SafeCsv::put($out, (array) $row);
            }
        } finally {
            fclose($out);
        }
        rename($partial, $this->folder()."/{$file}");

        return $file;
    }

    private function copyTime(string $name): Carbon
    {
        preg_match('/^backup-(\d{4}-\d{2}-\d{2}-\d{6})\.tar$/', $name, $match);

        return Carbon::createFromFormat('Y-m-d-His', $match[1]);
    }

    /**
     * The staff accounts deactivated (and not reactivated since), those whose password was reset or whose invitation was
     * accepted, and the last role each account was given after the copy, read from the audit log before the restore
     * replaces it (#218, #231).
     *
     * @return array{deactivated: array<int, string>, password_reset: list<int>, invite_accepted: list<int>, role: array<int, string>} deactivated: account id => when; role: account id => role
     */
    private function staffChangesAfter(string $name): array
    {
        $changes = ['deactivated' => [], 'password_reset' => [], 'invite_accepted' => [], 'role' => []];
        $entries = DB::table('audit_log_entries')->where('subject_table', 'staff_accounts')
            ->whereIn('action', ['staff.deactivate', 'staff.reactivate', 'staff.password_reset', 'staff.role_change', 'staff.invite_accept'])
            ->where('occurred_at', '>', $this->copyTime($name)->toIso8601String())->orderBy('id')->get();
        foreach ($entries as $entry) {
            if ($entry->action === 'staff.deactivate') {
                $changes['deactivated'][$entry->subject_id] = $entry->occurred_at;
            } elseif ($entry->action === 'staff.reactivate') {
                unset($changes['deactivated'][$entry->subject_id]);
            } elseif ($entry->action === 'staff.invite_accept') {
                $changes['invite_accepted'][] = $entry->subject_id;
            } elseif ($entry->action === 'staff.role_change') {
                $changes['role'][$entry->subject_id] = json_decode((string) $entry->after_values, true)['role'] ?? null;
            } else {
                $changes['password_reset'][] = $entry->subject_id;
            }
        }

        return $changes;
    }

    /**
     * Redoes those changes on the restored accounts, so the restore never gives back access a person lost after the
     * copy, and writes an audit entry for each. A password reset after the copy cannot be redone, because the new
     * password is not known: the account gets a random one, so the old password stops working and the person asks
     * for a new reset link. An account the copy already has deactivated, but on an earlier date than the last
     * deactivation, gets that later date without a new entry, so the retention period (E-200) counts from the last
     * one. An Administrator is not deactivated again when no other active Administrator would be left. The last role an
     * account was given after the copy is given again: an account promoted after the copy is promoted again, and one
     * demoted is demoted again unless no other active Administrator would be left, so the restore never leaves the app
     * without an active Administrator. An invitation accepted after the copy is closed: its old link stops working and the account gets a random
     * password, so the person asks for a new one, as after a reset. Returns the emails of the accounts changed.
     *
     * @param  array{deactivated: array<int, string>, password_reset: list<int>, invite_accepted: list<int>, role: array<int, string>}  $changes
     * @return array{staff_deactivated: list<string>, staff_password_reset: list<string>, staff_role_removed: list<string>, staff_role_given: list<string>}
     */
    private function redoStaffChanges(string $name, array $changes): array
    {
        $log = app(AuditLog::class);
        $reason = "Restored from {$name}";
        $done = ['staff_deactivated' => [], 'staff_password_reset' => [], 'staff_role_removed' => [], 'staff_role_given' => []];
        // The order is promotions, deactivations, demotions. Promotions go first so the two guards below see the
        // Administrators given after the copy; deactivations go before demotions so a demotion sees who is deactivated
        // again. Each step checks the roles as they are by then, so none can take the last active Administrator.
        foreach ($changes['role'] as $id => $role) {
            $account = StaffAccount::query()->whereKey($id)->where('role', 'staff')->first();
            if ($role === 'admin' && $account !== null) {
                $account->forceFill(['role' => 'admin'])->save();
                $log->recordSystem('staff.role_change', $account, ['role' => 'staff'], ['role' => 'admin'], $reason);
                $done['staff_role_given'][] = $account->email;
            }
        }
        foreach ($changes['deactivated'] as $id => $at) {
            $account = StaffAccount::query()->whereKey($id)->first();
            if ($account === null) {
                continue;
            }
            if ($account->deactivated_at === null) {
                if ($account->role === 'admin' && ! $this->otherActiveAdministrator($id)) {
                    continue;
                }
                $before = $account->status();
                $account->forceFill(['deactivated_at' => $at])->save();
                $log->recordSystem('staff.deactivate', $account, ['status' => $before], ['status' => $account->status()], $reason);
                $done['staff_deactivated'][] = $account->email;
            } elseif ($account->deactivated_at->lt(Carbon::parse($at))) {
                $account->forceFill(['deactivated_at' => $at])->save();
            }
        }
        foreach ($changes['role'] as $id => $role) {
            $account = StaffAccount::query()->whereKey($id)->where('role', 'admin')->first();
            if ($role === 'staff' && $account !== null && $this->otherActiveAdministrator($id)) {
                $account->forceFill(['role' => 'staff'])->save();
                $log->recordSystem('staff.role_change', $account, ['role' => 'admin'], ['role' => 'staff'], $reason);
                $done['staff_role_removed'][] = $account->email;
            }
        }
        foreach (array_unique($changes['invite_accepted']) as $id) {
            $account = StaffAccount::query()->whereKey($id)->whereNull('password')->first();
            if ($account !== null) {
                EmailLink::query()->where('purpose', 'staff_invite')->where('staff_account_id', $id)->whereNull('used_at')->delete();
                $account->forceFill(['password' => Str::random(64)])->save();
                $log->recordSystem('staff.password_invalidate', $account, reason: $reason);
                $done['staff_password_reset'][] = $account->email;
            }
        }
        foreach (array_diff(array_unique($changes['password_reset']), $changes['invite_accepted']) as $id) {
            $account = StaffAccount::query()->whereKey($id)->whereNotNull('password')->first();
            if ($account !== null) {
                $account->forceFill(['password' => Str::random(64)])->save();
                $log->recordSystem('staff.password_invalidate', $account, reason: $reason);
                $done['staff_password_reset'][] = $account->email;
            }
        }

        return $done;
    }

    /**
     * @param  array<int, array{reason: string|null, at: string}>  $revoked  id => the reason and the time of the original revoke
     * @param  array{users_deleted: list<int>, authorizations_revoked: list<int>, athletes_withdrawn: list<int>, authorizations_released: list<int>}  $done
     */
    private function revokeAgain(array $revoked, bool $paid, AuditLog $log, string $reason, array &$done): void
    {
        foreach ($revoked as $id => $change) {
            $authorization = Authorization::query()->whereKey($id)->where('status', 'active')->where('type', $paid ? '=' : '<>', 'paid')->first();
            if ($authorization === null) {
                continue;
            }
            $before = ['status' => 'active', 'reason' => $authorization->reason];
            // updated_at is the date A-07 shows for a refund, so it keeps the day the refund was made, not the restore's.
            $authorization->forceFill(['status' => 'revoked', 'reason' => $change['reason'], 'updated_at' => Carbon::parse($change['at'])])->save();
            $log->recordSystem('authorization.revoke', $authorization, $before, ['status' => 'revoked', 'reason' => $change['reason']], $reason);
            $done['authorizations_revoked'][] = (int) $id;
        }
    }

    /** Whether an Administrator other than this account is active and has a password. */
    private function otherActiveAdministrator(int $id): bool
    {
        return StaffAccount::query()->where('role', 'admin')->whereNull('deactivated_at')->whereNotNull('password')->whereKeyNot($id)->exists();
    }

    /**
     * The User accounts deleted, the authorizations an Administrator or the store sync revoked, the athletes withdrawn from the roster (and
     * not reinstated since) and the authorization numbers released after the copy, read from the audit log before the
     * restore replaces it (#246). Both the person's own deletion and an Administrator's are logged, with no data in the
     * entry.
     *
     * @return array{users_deleted: list<int>, authorizations_revoked: array<int, array{reason: string|null, at: string}>, athletes_withdrawn: list<int>, authorizations_released: list<int>} authorizations_revoked: id => reason and time
     */
    private function userChangesAfter(string $name): array
    {
        $changes = ['users_deleted' => [], 'authorizations_revoked' => [], 'athletes_withdrawn' => [], 'authorizations_released' => []];
        $entries = DB::table('audit_log_entries')
            ->whereIn('action', ['user.delete', 'authorization.revoke', 'store_sync.revoke', 'roster.withdraw', 'roster.reinstate', 'authorization.release'])
            ->where('occurred_at', '>', $this->copyTime($name)->toIso8601String())->orderBy('id')->get();
        foreach ($entries as $entry) {
            if ($entry->action === 'user.delete' && $entry->subject_table === 'users') {
                $changes['users_deleted'][] = (int) $entry->subject_id;
            } elseif (in_array($entry->action, ['authorization.revoke', 'store_sync.revoke'], true) && $entry->subject_table === 'authorizations') {
                // The reason an Administrator typed is in the values. The reason column of a redo's own entry says "Restored from", and a second restore of the same copy reads that entry. The sync revokes a refunded or cancelled order the same way.
                $changes['authorizations_revoked'][$entry->subject_id] = [
                    'reason' => json_decode((string) $entry->after_values, true)['reason'] ?? $entry->reason,
                    'at' => $entry->occurred_at,
                ];
            } elseif ($entry->action === 'roster.withdraw' && $entry->subject_table === 'roster_records') {
                $changes['athletes_withdrawn'][] = (int) $entry->subject_id;
            } elseif ($entry->action === 'roster.reinstate' && $entry->subject_table === 'roster_records') {
                // Reinstated since: the last of the two decides, so the athlete is not withdrawn again.
                $changes['athletes_withdrawn'] = array_diff($changes['athletes_withdrawn'], [(int) $entry->subject_id]);
            } elseif ($entry->action === 'authorization.release' && $entry->subject_table === 'authorizations') {
                $changes['authorizations_released'][] = (int) $entry->subject_id;
            }
        }
        foreach (['users_deleted', 'athletes_withdrawn', 'authorizations_released'] as $key) {
            $changes[$key] = array_values(array_unique($changes[$key]));
        }

        return $changes;
    }

    /**
     * First revokes again, with its reason and the date of the original revoke, each paid authorization revoked after the
     * copy (by an Administrator or by the store sync): a revoked paid authorization survives its account's deletion
     * (E-207), so it must be revoked before the deletions. Then deletes again the User accounts deleted after the copy, with
     * their data and with the same code as a deletion (UserAccountDeletion), even when the copy still has active access
     * for them: the privacy notice promises the data is gone. Then revokes again the other authorizations revoked after
     * the copy, unless the deletion of its account took it already; withdraws again each athlete withdrawn from the roster, with the code of a withdrawal
     * (RosterWithdrawal); and releases again each authorization number released, with the code of a release
     * (AuthorizationRelease), which deletes the authorization and queues its photos. An account, athlete or authorization
     * the copy does not have is skipped, and so is an athlete the copy already has withdrawn. Each change writes a system
     * audit entry. The photo files are deleted by the caller once the copy's photos are in place. Returns the ids changed.
     *
     * @param  array{users_deleted: list<int>, authorizations_revoked: array<int, array{reason: string|null, at: string}>, athletes_withdrawn: list<int>, authorizations_released: list<int>}  $changes
     * @return array{users_deleted: list<int>, authorizations_revoked: list<int>, athletes_withdrawn: list<int>, authorizations_released: list<int>}
     */
    private function redoUserChanges(string $name, array $changes): array
    {
        $log = app(AuditLog::class);
        $reason = "Restored from {$name}";
        $done = ['users_deleted' => [], 'authorizations_revoked' => [], 'athletes_withdrawn' => [], 'authorizations_released' => []];
        // A revoked paid authorization survives its account's deletion (E-207), so it is revoked before the deletions.
        $this->revokeAgain($changes['authorizations_revoked'], true, $log, $reason, $done);
        foreach ($changes['users_deleted'] as $id) {
            $user = User::query()->whereKey($id)->whereNull('deleted_at')->first();
            if ($user === null) {
                continue;
            }
            app(UserAccountDeletion::class)->anonymize($user, whileLocked: fn () => $log->recordSystem('user.delete', $user, reason: $reason), ignoreActiveAccess: true);
            $done['users_deleted'][] = $id;
        }
        $this->revokeAgain($changes['authorizations_revoked'], false, $log, $reason, $done);
        foreach ($changes['athletes_withdrawn'] as $id) {
            $athlete = RosterRecord::query()->whereKey($id)->whereNull('removed_at')->first();
            if ($athlete === null) {
                continue;
            }
            app(RosterWithdrawal::class)->withdraw($athlete, fn (array $before, array $after) => $log->recordSystem('roster.withdraw', $athlete, $before, $after, $reason));
            $done['athletes_withdrawn'][] = $id;
        }
        foreach ($changes['authorizations_released'] as $id) {
            $authorization = Authorization::query()->whereKey($id)->where('type', 'paid')->where('status', 'active')->first();
            if ($authorization === null) {
                continue;
            }
            // The photo paths are queued; the caller deletes the files after the copy's photos are in place.
            app(AuthorizationRelease::class)->release($authorization, fn (Authorization $row, array $before) => $log->recordSystem('authorization.release', $row, $before, reason: $reason));
            $done['authorizations_released'][] = $id;
        }

        return $done;
    }

    /**
     * Runs the five-year cleanup again, so data deleted for its age after the copy does not come back, and returns the ids
     * of the accounts it deleted, each with a system audit entry like the ones redoUserChanges writes, and whether it
     * finished. A failure is reported and does not stop the restore, which has worked by now; the accounts it deleted
     * before failing still get their entries.
     *
     * @return array{0: list<int>, 1: bool}
     */
    private function pruneAgain(string $name): array
    {
        $alive = User::query()->whereNull('deleted_at')->pluck('id')->all();
        try {
            if (Artisan::call('data:prune') !== 0) {
                throw new RuntimeException('The cleanup of old data failed after the restore: '.Artisan::output());
            }
            $ok = true;
        } catch (Throwable $e) {
            report($e);
            $ok = false;
        }
        $log = app(AuditLog::class);
        $deleted = [];
        foreach (User::query()->whereIn('id', $alive)->whereNotNull('deleted_at')->orderBy('id')->get() as $user) {
            $log->recordSystem('user.delete', $user, reason: "Restored from {$name}");
            $deleted[] = $user->id;
        }

        return [$deleted, $ok];
    }

    /**
     * Laravel turns the warning of a failed rename into an exception, so there is no false result to test for. The
     * old photos go back to their place when the new ones cannot be moved in; when that fails too they stay in
     * .old-<stamp> and the exception has the code PHOTOS_LEFT_BEHIND. Once the new photos are in place this returns and
     * leaves the old ones in .old-<stamp> for the caller to delete.
     */
    private function swapPhotos(string $root, string $incoming, string $stamp): void
    {
        $old = "{$root}/.old-{$stamp}";
        $moved = false;
        try {
            if (is_dir("{$root}/photos")) {
                $this->move("{$root}/photos", $old);
                $moved = true;
            }
            $this->move("{$incoming}/photos", "{$root}/photos");
        } catch (Throwable $e) {
            if ($moved) {
                try {
                    $this->move($old, "{$root}/photos");
                } catch (Throwable $back) {
                    report($back);
                    throw new RuntimeException("The photos could not be put back: they are in {$old}.", self::PHOTOS_LEFT_BEHIND, $e);
                }
            }
            throw $e;
        }
    }

    /** A rename that throws when it fails (Laravel turns its warning into an exception). */
    protected function move(string $from, string $to): void
    {
        if (! rename($from, $to)) {
            throw new RuntimeException("Could not move {$from} to {$to}.");
        }
    }

    /**
     * Writes the copy encrypted with the password, in openssl enc's format, so any server can open it without the
     * app. To decrypt:
     *
     *   openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -in backup-....tar.enc -out backup.tar
     *
     * The password is used here and never stored or logged.
     *
     * @param  resource  $out
     */
    public function writeEncrypted(string $path, string $password, $out): void
    {
        $salt = random_bytes(8);
        [$key, $iv] = $this->derive($password, $salt);
        fwrite($out, 'Salted__'.$salt);

        $pending = '';
        foreach ($this->plainChunks($path) as $chunk) {
            $pending .= $chunk;
            // Whole blocks only; the rest waits for the next read or the padded last block. CBC chains on the last block.
            $whole = strlen($pending) - strlen($pending) % 16;
            if ($whole === 0) {
                continue;
            }
            $cipher = openssl_encrypt(substr($pending, 0, $whole), 'aes-256-cbc', $key, OPENSSL_RAW_DATA | OPENSSL_ZERO_PADDING, $iv);
            fwrite($out, $cipher);
            $iv = substr($cipher, -16);
            $pending = substr($pending, $whole);
        }
        fwrite($out, openssl_encrypt($pending, 'aes-256-cbc', $key, OPENSSL_RAW_DATA, $iv));
    }

    /** Writes the plain tar of a stored copy to $target. */
    private function decryptTo(string $path, string $target): void
    {
        $out = fopen($target, 'wb');
        try {
            foreach ($this->plainChunks($path) as $chunk) {
                fwrite($out, $chunk);
            }
        } finally {
            fclose($out);
        }
    }

    /**
     * The plain tar of a stored copy, in pieces: decrypted with the app key, or as it is for a copy stored before
     * encryption at rest (it does not start with "Salted__").
     *
     * @return \Generator<int, string>
     */
    private function plainChunks(string $path): \Generator
    {
        $in = fopen($path, 'rb');
        try {
            $head = (string) fread($in, 16);
            if (strlen($head) < 16 || ! str_starts_with($head, 'Salted__')) {
                yield $head;
                while (! feof($in)) {
                    yield (string) fread($in, 1 << 20);
                }

                return;
            }
            [$key, $iv] = $this->derive($this->atRestKey(), substr($head, 8, 8));
            $pending = '';
            while (! feof($in)) {
                $pending .= (string) fread($in, 1 << 20);
                // The last block holds the padding, so it waits for the end of the file.
                $whole = strlen($pending) - strlen($pending) % 16 - 16;
                if ($whole <= 0) {
                    continue;
                }
                $cipher = substr($pending, 0, $whole);
                yield (string) openssl_decrypt($cipher, 'aes-256-cbc', $key, OPENSSL_RAW_DATA | OPENSSL_ZERO_PADDING, $iv);
                $iv = substr($cipher, -16);
                $pending = substr($pending, $whole);
            }
            $last = openssl_decrypt($pending, 'aes-256-cbc', $key, OPENSSL_RAW_DATA, $iv);
            if ($last === false) {
                throw new RuntimeException('The backup could not be decrypted with the app key.');
            }
            yield $last;
        } finally {
            fclose($in);
        }
    }

    /** @return array{0: string, 1: string} the key and the IV, as openssl enc -pbkdf2 -iter 600000 -md sha256 derives them */
    private function derive(string $password, string $salt): array
    {
        $derived = hash_pbkdf2('sha256', $password, $salt, self::ITERATIONS, 48, true);

        return [substr($derived, 0, 32), substr($derived, 32, 16)];
    }

    /** The password of the stored copies: the app key, as written in .env. */
    private function atRestKey(): string
    {
        $key = (string) config('app.key');
        if ($key === '') {
            throw new RuntimeException('APP_KEY is not set, so the backup cannot be encrypted.');
        }

        return $key;
    }

    /** @return list<string> */
    private function connection(): array
    {
        $db = config('database.connections.'.config('database.default'));

        return ["--host={$db['host']}", "--port={$db['port']}", "--username={$db['username']}", "--dbname={$db['database']}"];
    }

    /**
     * @param  list<string>  $command
     * @return string what the command printed
     */
    private function run(array $command): string
    {
        $db = config('database.connections.'.config('database.default'));
        $result = Process::env(['PGPASSWORD' => (string) $db['password']])->forever()->run($command);
        if ($result->failed()) {
            // The controller reports this message. PostgreSQL's DETAIL and CONTEXT lines quote the row (Key (email)=(...), COPY users, line 5: "..."), so their text goes.
            $output = preg_replace('/^(DETAIL|CONTEXT):.*$/m', '$1: [removed]', $result->errorOutput());
            throw new RuntimeException("{$command[0]} failed: ".$output);
        }

        return $result->output();
    }
}
