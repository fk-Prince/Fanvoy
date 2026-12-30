<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Domain\Admin\AdminPasswords;

/** Asks for the password of an admin in the window, twice and hidden. */
trait AsksForPassword
{
    /** Null when it was refused, and then the window says why. */
    private function askForPassword(string $email): ?string
    {
        $lengths = ['shortest' => AdminPasswords::SHORTEST, 'longest' => AdminPasswords::LONGEST];
        // Without the fallback, a terminal that cannot hide what is typed stops here instead of showing it.
        $password = (string) $this->secret(__('admin.command.password', ['length' => AdminPasswords::SHORTEST]), false);
        $problem = AdminPasswords::problem($password, $email);
        if ($problem !== null) {
            $this->error(__($problem === 'too_common' ? 'admin.command.common' : 'admin.command.length', $lengths));

            return null;
        }
        if (! hash_equals($password, (string) $this->secret(__('admin.command.repeat'), false))) {
            $this->error(__('admin.command.different'));

            return null;
        }

        return $password;
    }
}
