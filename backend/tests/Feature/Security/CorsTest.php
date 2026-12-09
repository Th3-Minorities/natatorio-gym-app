<?php

namespace Tests\Feature\Security;

use Tests\TestCase;

/**
 * The #210 scan found "Access-Control-Allow-Origin: *" on every API answer. The PWA calls the API from its
 * own address, so a page on another site must get no CORS header and the browser keeps the answer from it.
 */
class CorsTest extends TestCase
{
    public function test_another_site_gets_no_cors_header(): void
    {
        $this->getJson('/api/health', ['Origin' => 'https://evil.example'])
            ->assertOk()
            ->assertHeaderMissing('Access-Control-Allow-Origin');
    }

    public function test_a_preflight_from_another_site_is_not_allowed(): void
    {
        $this->call('OPTIONS', '/api/user/sign-in', server: [
            'HTTP_ORIGIN' => 'https://evil.example',
            'HTTP_ACCESS_CONTROL_REQUEST_METHOD' => 'POST',
        ])->assertHeaderMissing('Access-Control-Allow-Origin');
    }
}
