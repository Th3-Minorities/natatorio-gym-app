<?php

// The PWA and the API share one address (architecture.md, D2), so no other site may read an API answer (#210).
// Laravel's default answers every origin with "Access-Control-Allow-Origin: *".
return [
    'paths' => [],
];
