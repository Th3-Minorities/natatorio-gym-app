<?php

namespace Tests\Feature\StaffAccounts;

use App\Models\AuditLogEntry;
use App\Models\EmailLink;
use App\Models\StaffAccount;
use App\Notifications\StaffInvitation;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/** An Administrator lists staff accounts, invites a person by email and resends the invitation (REQ-F-88, A-15). */
class StaffInviteTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    private StaffAccount $admin;

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
        $this->freezeSecond();
        $this->admin = StaffAccount::factory()->admin()->create(['name' => 'Lorena Ortiz']);
    }

    private function asAdmin(): static
    {
        return $this->actingAs($this->admin, 'staff')->fromThePwa();
    }

    private function invite(array $input = []): TestResponse
    {
        return $this->asAdmin()->postJson('/api/staff/accounts', [
            'name' => 'Yariel Nieves León',
            'email' => 'yariel.nieves@example.edu',
            'role' => 'staff',
            ...$input,
        ]);
    }

    public function test_the_list_shows_each_account_with_its_status(): void
    {
        StaffAccount::factory()->create(['name' => 'Mariel Vélez Soto']);
        StaffAccount::factory()->create(['name' => 'Nayeli Lugo Paz', 'password' => null]);
        StaffAccount::factory()->deactivated()->create(['name' => 'Damián Ruiz Solís']);

        $accounts = $this->asAdmin()->getJson('/api/staff/accounts')->assertOk()->json('accounts');

        $this->assertSame(
            [
                ['Lorena Ortiz', 'admin', 'active'],
                ['Mariel Vélez Soto', 'staff', 'active'],
                ['Nayeli Lugo Paz', 'staff', 'invited'],
                ['Damián Ruiz Solís', 'staff', 'deactivated'],
            ],
            array_map(fn ($a) => [$a['name'], $a['role'], $a['status']], $accounts),
        );
        $this->assertSame(['id', 'name', 'email', 'role', 'status'], array_keys($accounts[0]));
    }

    public function test_an_invite_creates_an_account_without_a_password_and_emails_a_single_use_link(): void
    {
        $this->invite()->assertCreated()
            ->assertJsonPath('account.status', 'invited')
            ->assertJsonPath('account.role', 'staff');

        $account = StaffAccount::query()->where('email', 'yariel.nieves@example.edu')->sole();
        $this->assertNull($account->password);
        $this->assertSame('es', $account->locale);

        $link = EmailLink::query()->where('staff_account_id', $account->id)->sole();
        $this->assertSame('staff_invite', $link->purpose);
        $this->assertNull($link->used_at);
        $this->assertTrue($link->expires_at->equalTo(now()->addDays(7)));

        Notification::assertSentTo($account, StaffInvitation::class, function (StaffInvitation $mail) use ($link) {
            // Only the hash is stored; the email carries the token itself.
            return hash('sha256', $mail->token) === $link->token_hash;
        });
    }

    public function test_the_emailed_token_opens_the_invitation(): void
    {
        $this->invite()->assertCreated();
        $account = StaffAccount::query()->where('email', 'yariel.nieves@example.edu')->sole();
        $token = Notification::sent($account, StaffInvitation::class)->sole()->token;

        $this->fromThePwa()->postJson('/api/staff/invitation/validate', ['token' => $token])
            ->assertOk()->assertExactJson(['name' => 'Yariel Nieves León', 'email' => 'yariel.nieves@example.edu', 'role' => 'staff']);
    }

    public function test_the_email_uses_the_account_language_and_the_staff_link(): void
    {
        $texts = [
            'es' => ['Invitación al equipo del gimnasio', 'Crear tu contraseña'],
            'en' => ['Invitation to the gym team', 'Create your password'],
        ];
        foreach ($texts as $locale => [$subject, $action]) {
            $account = StaffAccount::factory()->create(['locale' => $locale, 'password' => null]);
            $mail = (new StaffInvitation('plain-token'))->toMail($account);
            $this->assertSame($subject, $mail->subject);
            $this->assertStringContainsString('/staff/invitacion?token=plain-token', $mail->viewData['url']);
            $this->assertStringContainsString($action, (string) $mail->render());
        }
    }

    public function test_an_invite_writes_the_audit_log_without_the_email(): void
    {
        $this->invite(['role' => 'admin'])->assertCreated();

        $entry = AuditLogEntry::query()->where('action', 'staff.invite')->sole();
        $this->assertSame($this->admin->id, $entry->staff_account_id);
        $this->assertSame('staff_accounts', $entry->subject_table);
        $this->assertSame(['name' => 'Yariel Nieves León', 'role' => 'admin'], $entry->after_values);
    }

    public function test_an_email_already_used_by_a_staff_account_is_refused_in_any_case(): void
    {
        StaffAccount::factory()->deactivated()->create(['email' => 'yariel.nieves@example.edu']);

        $this->invite(['email' => 'Yariel.Nieves@EXAMPLE.edu'])
            ->assertUnprocessable()
            ->assertJsonPath('error.code', 'validation_failed')
            ->assertJsonPath('error.details.email', ['unique']);
        Notification::assertNothingSent();
    }

    public function test_the_inputs_are_checked_on_the_server(): void
    {
        $this->invite(['name' => '', 'email' => 'not-an-email', 'role' => 'owner'])
            ->assertUnprocessable()
            ->assertJsonPath('error.details.name', ['required'])
            ->assertJsonPath('error.details.email', ['email'])
            ->assertJsonPath('error.details.role', ['in']);

        $this->invite(['name' => str_repeat('a', 256)])->assertJsonPath('error.details.name', ['max']);
        $this->assertSame(1, StaffAccount::query()->count());
    }

    public function test_injection_attempts_are_kept_as_plain_text(): void
    {
        $name = "Robert'); DROP TABLE staff_accounts;-- <script>alert(1)</script>";
        $this->invite(['name' => $name])->assertCreated()->assertJsonPath('account.name', $name);

        $this->assertSame($name, StaffAccount::query()->where('email', 'yariel.nieves@example.edu')->value('name'));
        $this->invite(['email' => "x' OR '1'='1@example.edu"])->assertUnprocessable();
    }

    public function test_resending_replaces_the_old_link(): void
    {
        $this->invite()->assertCreated();
        $account = StaffAccount::query()->where('email', 'yariel.nieves@example.edu')->sole();
        $old = EmailLink::query()->where('staff_account_id', $account->id)->sole();

        $this->asAdmin()->postJson("/api/staff/accounts/{$account->id}/invitation")->assertNoContent();

        $this->assertModelMissing($old);
        $this->assertSame(1, EmailLink::query()->where('staff_account_id', $account->id)->count());
        Notification::assertSentToTimes($account, StaffInvitation::class, 2);
        $this->assertSame(1, AuditLogEntry::query()->where('action', 'staff.invite_resend')->count());
    }

    public function test_resending_after_the_link_expired_gives_a_working_link(): void
    {
        Http::fake(['api.pwnedpasswords.com/*' => Http::response('')]);
        $this->invite()->assertCreated();
        $account = StaffAccount::query()->where('email', 'yariel.nieves@example.edu')->sole();
        $expired = Notification::sent($account, StaffInvitation::class)->sole()->token;

        $this->travel(8)->days();
        $this->fromThePwa()->postJson('/api/staff/invitation/validate', ['token' => $expired])
            ->assertJsonPath('error.code', 'staff_invite_link_invalid');

        // The Administrator's own sign-in from 8 days ago has ended; the resend comes from a new one.
        $this->flushSession();
        $this->asAdmin()->postJson("/api/staff/accounts/{$account->id}/invitation")->assertNoContent();
        $fresh = Notification::sent($account, StaffInvitation::class)->last()->token;

        $this->assertNotSame($expired, $fresh);
        $this->fromThePwa()->postJson('/api/staff/invitation/validate', ['token' => $fresh])->assertOk();
        $this->fromThePwa()->postJson('/api/staff/invitation/accept', [
            'token' => $fresh, 'password' => 'una frase larga para el gimnasio', 'password_confirmation' => 'una frase larga para el gimnasio',
        ])->assertNoContent();
        $this->assertNotNull($account->fresh()->password);
    }

    public function test_only_invited_accounts_get_a_new_invitation(): void
    {
        $active = StaffAccount::factory()->create();
        $deactivated = StaffAccount::factory()->deactivated()->create(['password' => null]);

        foreach ([$active, $deactivated] as $account) {
            $this->asAdmin()->postJson("/api/staff/accounts/{$account->id}/invitation")
                ->assertConflict()
                ->assertJsonPath('error.code', 'staff_account_not_invited');
        }
        Notification::assertNothingSent();
    }

    public function test_an_unknown_account_is_not_found(): void
    {
        $this->asAdmin()->postJson('/api/staff/accounts/999999/invitation')->assertNotFound();
        $this->asAdmin()->postJson('/api/staff/accounts/abc/invitation')->assertNotFound();
    }

    public function test_staff_are_forbidden_to_list_or_invite(): void
    {
        $staff = StaffAccount::factory()->create();
        $invited = StaffAccount::factory()->create(['password' => null]);

        $this->actingAs($staff, 'staff')->fromThePwa()->getJson('/api/staff/accounts')
            ->assertForbidden()->assertJsonPath('error.code', 'forbidden');
        $this->actingAs($staff, 'staff')->fromThePwa()->postJson('/api/staff/accounts', [
            'name' => 'X', 'email' => 'x@example.edu', 'role' => 'admin',
        ])->assertForbidden();
        $this->actingAs($staff, 'staff')->fromThePwa()->postJson("/api/staff/accounts/{$invited->id}/invitation")
            ->assertForbidden();
        Notification::assertNothingSent();
    }

    public function test_nobody_signed_in_cannot_list_or_invite(): void
    {
        $this->fromThePwa()->getJson('/api/staff/accounts')->assertUnauthorized();
        $this->fromThePwa()->postJson('/api/staff/accounts', [])->assertUnauthorized();
    }

    // Was path SA-57. The 256 character name is refused in ::the_inputs_are_checked_on_the_server.
    public function test_a_name_of_255_characters_is_invited(): void
    {
        $name = str_repeat('a', 255);
        $this->invite(['name' => $name])->assertCreated()->assertJsonPath('account.name', $name);
    }

    // Was path SA-61.
    public function test_the_eleventh_invitation_in_a_minute_must_wait(): void
    {
        for ($i = 1; $i <= 10; $i++) {
            $this->invite(['email' => "persona{$i}@example.edu"])->assertCreated();
        }
        $this->invite(['email' => 'persona11@example.edu'])->assertTooManyRequests()->assertJsonPath('error.code', 'too_many_requests');
        $this->assertSame(0, StaffAccount::query()->where('email', 'persona11@example.edu')->count());
    }
}
