<?php

namespace App\Console\Commands;

use App\Models\StaffAccount;
use App\Services\AuditLog;
use App\Services\SignInThrottle;
use Illuminate\Console\Command;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

/**
 * Creates the first Administrator (REQ-F-88). The install script (#66) runs it once with
 * --name and --email; a person running it by hand is asked for what is missing. With --reset it gives a new
 * password to an existing active Administrator, for when none of them can sign in.
 */
class CreateAdministrator extends Command
{
    protected $signature = 'staff:create-admin
        {--name= : Full name, shown in the audit log}
        {--email= : Email the Administrator signs in with}
        {--locale=es : Language of the account, es or en}
        {--reset : Give a new password to the active Administrator with --email instead of creating one}';

    protected $description = 'Create the first Administrator account and show its password once';

    public function handle(): int
    {
        if ($this->option('reset')) {
            return $this->resetPassword();
        }

        // Admins invite everyone else (#84). A restore brings its own Administrators back.
        if (StaffAccount::query()->where('role', 'admin')->whereNull('deactivated_at')->exists()) {
            $this->error('An active Administrator already exists. Nothing was created.');

            return self::FAILURE;
        }

        $data = [
            'name' => trim((string) ($this->option('name') ?? $this->askIfInteractive('Full name'))),
            'email' => trim((string) ($this->option('email') ?? $this->askIfInteractive('Email'))),
            'locale' => $this->option('locale'),
        ];

        $validator = Validator::make($data, [
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'string', 'max:255', 'email:rfc'],
            'locale' => ['required', 'in:es,en'],
        ]);

        if ($validator->fails()) {
            foreach ($validator->errors()->all() as $message) {
                $this->error($message);
            }

            return self::FAILURE;
        }

        // Letters and digits only, so it is easy to type from the screen.
        $password = Str::password(20, symbols: false);

        try {
            // Its own transaction, so PostgreSQL rolls back only this insert when the email is taken.
            DB::transaction(fn () => StaffAccount::query()->create([...$data, 'role' => 'admin', 'password' => $password]));
        } catch (UniqueConstraintViolationException) {
            // The unique index ignores case (data-model.md section 5).
            $this->error('Another staff account already uses this email. Nothing was created.');

            return self::FAILURE;
        }

        $this->info("Administrator created for {$data['email']}.");
        $this->line("Password: {$password}");
        $this->warn('This password is shown only once. Give it to the Administrator now.');

        return self::SUCCESS;
    }

    /** Same password and one-time printing as a new account. Role, status and email never change. */
    private function resetPassword(): int
    {
        // The account already has its name and language: refuse what would be ignored, before any change.
        if ($this->option('name') !== null || $this->input->hasParameterOption('--locale')) {
            $this->error('--reset takes only --email. Nothing was changed.');

            return self::FAILURE;
        }

        $email = trim((string) ($this->option('email') ?? $this->askIfInteractive('Email')));
        $password = Str::password(20, symbols: false);

        $account = DB::transaction(function () use ($email, $password) {
            $account = StaffAccount::query()->whereRaw('lower(email) = lower(?)', [$email])
                ->where('role', 'admin')->whereNull('deactivated_at')->whereNotNull('password')->lockForUpdate()->first();
            if ($account === null) {
                return null;
            }
            // A new password changes the fingerprint every sign-in of the account carries, so all of them end (#84).
            $account->forceFill(['password' => $password])->save();
            DB::table('staff_password_reset_tokens')->whereRaw('lower(email) = lower(?)', [$account->email])->delete();
            app(AuditLog::class)->recordSystem('staff.password_reset', $account);

            return $account;
        });

        if ($account === null) {
            $this->error('No active Administrator has this email. Nothing was changed.');

            return self::FAILURE;
        }

        (new SignInThrottle('staff-sign-in'))->clearAfterReset($account->email);

        $this->info("Password reset for {$account->email}.");
        $this->line("Password: {$password}");
        $this->warn('This password is shown only once. Give it to the Administrator now.');

        return self::SUCCESS;
    }

    private function askIfInteractive(string $question): ?string
    {
        return $this->input->isInteractive() ? $this->ask($question) : null;
    }
}
