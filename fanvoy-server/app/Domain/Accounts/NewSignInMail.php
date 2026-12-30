<?php

declare(strict_types=1);

namespace App\Domain\Accounts;

use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/** Tells the owner of an account that a phone was signed in. */
final class NewSignInMail extends Mailable
{
    public readonly string $device;

    /** The time is private, because the framework gives public ones to the view as they are. */
    public function __construct(string $deviceName, private readonly Carbon $at)
    {
        // Whoever signed in chose this name. Without dots, slashes and signs it cannot become a link in our email.
        $this->device = Str::limit(Str::squish(preg_replace('/[^\p{L}\p{N}\'’()_-]+/u', ' ', $deviceName) ?? ''), 40, '');
    }

    public function envelope(): Envelope
    {
        return new Envelope(subject: __('mail.new_sign_in.subject'));
    }

    public function content(): Content
    {
        return new Content(text: 'mail.new-sign-in', with: [
            'device' => $this->device, 'at' => $this->at->copy()->utc()->format('j F Y, H:i').' UTC',
        ]);
    }
}
