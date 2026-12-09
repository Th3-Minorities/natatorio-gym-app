<?php

namespace Tests\Feature\Auth;

use App\Models\StaffAccount;
use App\Models\User;
use App\Models\WaiverAcceptance;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Schema;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

class EmergencyContactTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    private const CONTACT = ['emergency_contact_name' => 'Ana Rodríguez', 'emergency_contact_phone' => '787 555 0100'];

    private function signedInUser(): User
    {
        $user = User::factory()->create(['current_session_id' => 'current-device']);
        WaiverAcceptance::factory()->create(['user_id' => $user->id, ...self::CONTACT]);
        $this->actingAs($user, 'web')->withSession(['user_session_id' => 'current-device'])->fromThePwa();

        return $user;
    }

    public function test_the_user_reads_their_own_contact(): void
    {
        $this->signedInUser();
        WaiverAcceptance::factory()->create(['emergency_contact_name' => 'Someone Else', 'emergency_contact_phone' => '787 000 0000']);

        $this->getJson('/api/user/emergency-contact')->assertOk()->assertExactJson(self::CONTACT);
    }

    public function test_the_user_changes_only_their_own_contact(): void
    {
        $user = $this->signedInUser();
        $other = WaiverAcceptance::factory()->create();
        $before = $other->fresh()->getAttributes();
        $own = WaiverAcceptance::where('user_id', $user->id)->firstOrFail();
        $new = ['emergency_contact_name' => 'Luis Pérez', 'emergency_contact_phone' => '+1 (939) 555-0199'];

        $this->putJson('/api/user/emergency-contact', [
            ...$new, 'user_id' => $other->user_id, 'full_name' => 'Someone Else', 'waiver_version' => '1999-01',
        ])->assertOk()->assertExactJson($new);

        $this->assertDatabaseHas('waiver_acceptances', ['user_id' => $user->id, ...$new]);
        $this->assertSame($own->full_name, $own->fresh()->full_name);
        $this->assertSame($own->waiver_version, $own->fresh()->waiver_version);
        $this->assertSame($before, $other->fresh()->getAttributes());
    }

    public function test_invalid_name_or_phone_is_refused_without_changes(): void
    {
        $user = $this->signedInUser();
        foreach ([
            ['emergency_contact_name' => '', 'emergency_contact_phone' => '787 555 0101'],
            ['emergency_contact_name' => '   ', 'emergency_contact_phone' => '787 555 0101'],
            ['emergency_contact_name' => 'Luis', 'emergency_contact_phone' => '123'],
            ['emergency_contact_name' => 'Luis', 'emergency_contact_phone' => 'call me maybe'],
            ['emergency_contact_name' => 'Luis'],
            ['emergency_contact_name' => ['Luis'], 'emergency_contact_phone' => '787 555 0101'],
            ['emergency_contact_name' => str_repeat('a', 256), 'emergency_contact_phone' => '787 555 0101'],
            ['emergency_contact_name' => 'Luis', 'emergency_contact_phone' => str_repeat('1', 31)],
        ] as $body) {
            $this->putJson('/api/user/emergency-contact', $body)->assertUnprocessable();
        }
        $this->assertDatabaseHas('waiver_acceptances', ['user_id' => $user->id, ...self::CONTACT]);
    }

    public function test_sql_and_script_are_kept_as_plain_text_in_the_name_and_refused_in_the_phone(): void
    {
        $user = $this->signedInUser();
        foreach (["' OR '1'='1", "x'; DROP TABLE waiver_acceptances; --", '<script>alert(1)</script>'] as $input) {
            $this->putJson('/api/user/emergency-contact', ['emergency_contact_name' => $input, 'emergency_contact_phone' => '787 555 0101'])
                ->assertOk()->assertJsonPath('emergency_contact_name', $input);
            $this->getJson('/api/user/emergency-contact')->assertOk()->assertJsonPath('emergency_contact_name', $input);
            $this->putJson('/api/user/emergency-contact', ['emergency_contact_name' => 'Luis', 'emergency_contact_phone' => $input])
                ->assertUnprocessable()->assertDontSee('<script>', escape: false);
        }
        $this->assertTrue(Schema::hasTable('waiver_acceptances'));
        $this->assertSame(1, WaiverAcceptance::query()->where('user_id', $user->id)->count());
    }

    public function test_an_account_without_a_waiver_gets_not_found(): void
    {
        $user = User::factory()->create(['current_session_id' => 'device']);
        $this->actingAs($user, 'web')->withSession(['user_session_id' => 'device'])->fromThePwa();

        $this->getJson('/api/user/emergency-contact')->assertNotFound();
        $this->putJson('/api/user/emergency-contact', self::CONTACT)->assertNotFound();
        $this->assertDatabaseCount('waiver_acceptances', 0);
    }

    public function test_a_staff_session_and_a_guest_are_refused(): void
    {
        WaiverAcceptance::factory()->create(self::CONTACT);
        $this->actingAs(StaffAccount::factory()->create(), 'staff')->fromThePwa();
        $this->getJson('/api/user/emergency-contact')->assertUnauthorized()->assertJsonPath('error.code', 'unauthenticated');
        $this->putJson('/api/user/emergency-contact', self::CONTACT)->assertUnauthorized()->assertJsonPath('error.code', 'unauthenticated');

        $this->app['auth']->forgetGuards();
        $this->fromThePwa()->getJson('/api/user/emergency-contact')->assertUnauthorized();
        $this->fromThePwa()->putJson('/api/user/emergency-contact', self::CONTACT)->assertUnauthorized();
    }
}
