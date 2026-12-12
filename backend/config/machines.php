<?php

// The machine guide (#201): the exercise set with its GIFs, from a folder outside git. docker-compose.yml mounts the
// repository's media/ folder here; on the server someone copies that folder in by hand (it is too big for git).
return [
    'path' => env('MACHINE_MEDIA_PATH') ?: '/var/www/media',
];
