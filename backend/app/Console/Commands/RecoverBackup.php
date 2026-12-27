<?php

namespace App\Console\Commands;

use App\Services\Backups;
use Illuminate\Console\Command;
use RuntimeException;
use Throwable;

/**
 * After a restore that failed and whose automatic roll back failed too, puts the present data back from the safety
 * copy and opens the app (Backups::recover). Safe to run again after a failure.
 */
class RecoverBackup extends Command
{
    protected $signature = 'backups:recover {--force : Do not ask first}';

    protected $description = 'Put the present data back from the safety copy a failed restore kept, and open the app';

    public function handle(Backups $backups): int
    {
        try {
            $copy = $backups->waitingSafetyCopy();
        } catch (RuntimeException $e) {
            $this->error($e->getMessage().' Nothing was changed.');

            return self::FAILURE;
        }

        if (! $this->option('force') && ! $this->confirm("Load {$copy['name']} (made {$copy['at']->toDateTimeString()}) over the database and open the app?")) {
            $this->line('Nothing was changed.');

            return self::FAILURE;
        }

        try {
            $backups->recover();
        } catch (Throwable $e) {
            report($e);
            // The program's name only: its own message can carry what it was loading.
            $this->error('The recovery failed: '.(preg_match('/^\w+ failed(?=: )/', $e->getMessage(), $step) ? $step[0] : $e::class).'. The details are in the log.');
            $this->line('The safety copy and the maintenance mode stay. Run the command again once that is fixed.');

            return self::FAILURE;
        }

        $this->info('The present data is back and the app is open.');

        return self::SUCCESS;
    }
}
