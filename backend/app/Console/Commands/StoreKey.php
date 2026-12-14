<?php

namespace App\Console\Commands;

use App\Exceptions\StoreSyncFailed;
use App\Services\StoreSync;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Validator;

/**
 * Saves the store's read-only key from the server until the Store sync screen (A-07) is built (E-221). The key and
 * secret are asked with hidden input, never taken as arguments, so they stay out of the shell history.
 */
class StoreKey extends Command
{
    protected $signature = 'store:key';

    protected $description = 'Save the store read-only key, encrypted, after testing it against the store, then run the first sync';

    public function handle(StoreSync $sync): int
    {
        $input = [
            'consumer_key' => trim((string) $this->secret('Consumer key (ck_...)')),
            'consumer_secret' => trim((string) $this->secret('Consumer secret (cs_...)')),
        ];

        $validator = Validator::make($input, StoreSync::KEY_RULES);
        if ($validator->fails()) {
            foreach ($validator->errors()->all() as $message) {
                $this->error($message);
            }

            return self::FAILURE;
        }

        try {
            $connection = $sync->saveKey($input['consumer_key'], $input['consumer_secret'], null);
        } catch (StoreSyncFailed $failure) {
            $this->error("Could not save the key ({$failure->errorCode}). Nothing was saved.");

            return self::FAILURE;
        }

        $this->info("Store key saved, ending in {$connection->key_last7}.");

        // Lookups refuse to ask the store before the first full import, so without this run new numbers get 503 until the schedule.
        try {
            $sync->run('scheduled');
        } catch (StoreSyncFailed $failure) {
            $this->error("Could not run the first sync ({$failure->errorCode}). The key stays saved; the scheduled sync tries again.");

            return self::FAILURE;
        }
        $this->info('First sync done.');

        return self::SUCCESS;
    }
}
