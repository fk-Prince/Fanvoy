<?php

declare(strict_types=1);

namespace App\Domain\Accounts;

use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use SensitiveParameter;

/** Plain text. The code is not in the subject, which phones show on a locked screen. */
final class SignInCodeMail extends Mailable
{
    public function __construct(#[SensitiveParameter] public readonly string $code) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: __('mail.sign_in_code.subject'));
    }

    public function content(): Content
    {
        return new Content(text: 'mail.sign-in-code', with: [
            'code' => $this->code, 'minutes' => config('fanvoy.sign_in.code_minutes'),
        ]);
    }
}
