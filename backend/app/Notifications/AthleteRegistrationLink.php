<?php

namespace App\Notifications;

use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * Sent to the roster email, in the language of the screen that asked. A registration link opens the athlete
 * registration (diagram 4); with linking, "Soy atleta" asked for it and it opens the link page (diagram 7).
 */
class AthleteRegistrationLink extends Notification
{
    public function __construct(public readonly string $token, public readonly string $language, public readonly bool $linking = false) {}

    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $locale = $this->language === 'en' ? 'en' : 'es';
        $file = $this->linking ? 'athlete_link_mail' : 'athlete_mail';
        $text = trans($file, [], $locale);
        $text['expiry'] = trans($file.'.expiry', ['hours' => config('registration.athlete_link_hours')], $locale);
        $path = $this->linking ? '/athlete-link' : '/register/athlete';
        $url = rtrim(config('app.url'), '/').$path.'?'.http_build_query(['token' => $this->token]);

        return (new MailMessage)->subject($text['subject'])
            ->view('mail.athlete-registration-link', ['texts' => $text, 'url' => $url, 'locale' => $locale]);
    }
}
