<?php

namespace Tests;

use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use RuntimeException;

abstract class TestCase extends BaseTestCase
{
    /**
     * Runs before traits like RefreshDatabase, which wipe tables,
     * so tests can never touch the development database.
     */
    protected function setUpTraits()
    {
        $database = config('database.connections.'.config('database.default').'.database');

        // php artisan test --parallel gives each process its own copy, named like natatorio_gym_test_test_1.
        if (preg_match('/_test(_test_\d+)?$/', (string) $database) !== 1) {
            throw new RuntimeException("Tests must use a *_test database, not \"{$database}\". Check phpunit.xml.");
        }

        return parent::setUpTraits();
    }
}
