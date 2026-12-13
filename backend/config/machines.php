<?php

// The machine guide (#201): the exercise set with its GIFs, from a folder outside git. docker-compose.yml mounts the
// repository's media/ folder here; on the server someone copies that folder in by hand (it is too big for git).
// Replacing the GIF set there needs the GIF cache version raised in frontend/service-worker.ts (GIF_CACHE).
return [
    'path' => env('MACHINE_MEDIA_PATH') ?: '/var/www/media',
    // The steps in Spanish, by their English text. In git: the team translated the set's steps (#201).
    'steps_es' => resource_path('machines/steps.es.json'),
];
