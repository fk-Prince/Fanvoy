<?php

declare(strict_types=1);

namespace App\Domain\Accounts;

use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Support\Carbon;

/** Tells the owner of an account that its password was set or changed. */
final class PasswordChangedMail extends Mailable
{
    /** Private, because the framework gives public ones to the view as they are. */
    public function __construct(private readonly Carbon $at) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: __('mail.password_changed.subject'));
    }

    public function content(): Content
    {
        return new Content(text: 'mail.password-changed', with: ['at' => $this->at->copy()->utc()->format('j F Y, H:i').' UTC']);
    }
}
