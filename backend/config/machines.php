<?php

// The machine guide (#201): the exercise set with its animations (WebP), from a folder outside git. docker-compose.yml mounts the
// repository's media/ folder here; on the server someone copies that folder in by hand (machine_guide_webp.7z in the
// WEBP_ASSETS release unpacks to media/). Replacing the animations needs GIF_CACHE raised in frontend/service-worker.ts.
return [
    'path' => env('MACHINE_MEDIA_PATH') ?: '/var/www/media',
    // The steps in Spanish, by their English text. In git: the team translated the set's steps (#201).
    'steps_es' => resource_path('machines/steps.es.json'),
];
