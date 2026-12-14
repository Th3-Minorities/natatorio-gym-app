<?php

// The official waiver text of the Department of Athletic Activities, received 2026-12-12.
// A new text needs a new version. Each text is the title, a blank line, then one paragraph per block.
$officialWaiver = implode("\n\n", [
    'Consentimiento informado y aceptación de responsabilidad',
    'Yo declaro que he decidido utilizar voluntariamente las instalaciones del gimnasio C-Gym para realizar ejercicios y actividades físicas. Reconozco que la práctica de ejercicios físicos conlleva ciertos riesgos, incluyendo caídas, golpes, lesiones musculares, lesiones en las articulaciones y otras situaciones que pudieran afectar mi salud. Mediante la aceptación de este documento, acepto lo siguiente:',
    '1. Condición física y de salud: Es mi responsabilidad conocer mis condiciones físicas y de salud, así como determinar si estoy en condiciones de realizar las actividades que ofrece el gimnasio.',
    '2. Uso de las instalaciones: Me comprometo a utilizar correctamente los equipos, seguir las instrucciones del personal y cumplir con las normas de seguridad establecidas para el uso del gimnasio.',
    '3. Aceptación de riesgos: Reconozco y acepto los riesgos relacionados con la práctica de ejercicios físicos y asumo la responsabilidad por mi participación y por el uso de las instalaciones y los equipos.',
    '4. Relevo de responsabilidad: Relevo a la Universidad de Puerto Rico, al Recinto Universitario de Mayagüez y a sus funcionarios de responsabilidad por lesiones, daños o complicaciones de salud que puedan surgir como resultado de los riesgos propios de estas actividades.',
    'Declaro que he leído y comprendido este documento, que he tenido la oportunidad de aclarar cualquier duda y que acepto voluntariamente sus términos.',
]);

return [
    // Provisional lookup limits; the team has not selected REG-1 and REG-2 values.
    'ip_failures' => 10,
    'global_failures' => 100,
    'window_seconds' => 900,
    'slow_milliseconds' => 500,
    // Every Authorization Number lookup answers after at least this long, known or not (#25). The store ask itself
    // gives up after 2 seconds.
    'lookup_floor_milliseconds' => (int) env('REGISTRATION_LOOKUP_FLOOR_MS', 2500),
    'privacy_version' => '2026-12-14',
    // Athlete email link (REQ-F-15). The limits are E-73. The validity is REG-6: 24 hours, decided by the team.
    'athlete_link_hours' => 24,
    'athlete_link_resend_seconds' => 300,
    'athlete_links_per_day' => 5,
    // The domain of an institutional email; the roster paste refuses other emails (E-196).
    'institutional_email_domain' => env('INSTITUTIONAL_EMAIL_DOMAIN', 'upr.edu'),
    'waiver' => [
        'version' => 'oficial-2026-12-12',
        'es' => $officialWaiver,
        // E-195: the Department approves a translation before English Users see it, so English shows the official Spanish text.
        'en' => $officialWaiver,
    ],
];
