<?php

namespace App\Exceptions;

use RuntimeException;

/**
 * The store could not be read. $errorCode is stable for the PWA: store_not_configured, store_key_missing,
 * store_key_unreadable, store_key_rejected, store_key_no_read, store_owner_lost_rights, store_unreachable,
 * store_sync_running. Never carries the store's response or the request, so no key reaches a log.
 */
class StoreSyncFailed extends RuntimeException
{
    public function __construct(public readonly string $errorCode)
    {
        parent::__construct($errorCode);
    }
}
