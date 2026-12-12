<?php

namespace Tests\Feature;

use Tests\TestCase;

/** Outside Docker (which logs to stderr with its own rotation) the app log is one file a day, kept 14 days. */
class LogRotationTest extends TestCase
{
    public function test_the_app_log_rotates_daily_and_keeps_14_days(): void
    {
        $example = file_get_contents(base_path('.env.example'));

        $this->assertMatchesRegularExpression('/^LOG_STACK=daily$/m', $example);
        $this->assertMatchesRegularExpression('/^LOG_DAILY_DAYS=14$/m', $example);
        $this->assertSame('daily', config('logging.channels.daily.driver'));
        $this->assertSame(14, (int) config('logging.channels.daily.max_files'));
    }
}
