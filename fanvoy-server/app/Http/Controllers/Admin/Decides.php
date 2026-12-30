<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin;

use App\Models\Admin;
use App\Support\ServiceError;
use Closure;
use Illuminate\Contracts\View\View;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Throwable;

/** The page that explains one action and asks for a reason, and what happens after it is sent. */
trait Decides
{
    /** @param array<string, string> $names filled into the sentences */
    private function confirmPage(string $action, string $back, array $names, Request $request, ?string $personId = null): View
    {
        return view('admin.confirm', [
            'action' => $action, 'back' => $back, 'names' => $names, 'seen' => $this->seenUntil($request)->format('Y-m-d\TH:i:s.uP'),
            'shown' => $this->shown($request), 'person' => $personId,
        ]);
    }

    /** @param Closure(Admin, string, Carbon): void $work gets the moderator, the reason and until when reports were seen */
    private function decide(Request $request, string $action, string $back, Closure $work): RedirectResponse
    {
        $input = $request->validate(
            ['note' => ['required', 'string', 'min:3', 'max:500', 'regex:/^[^\x00]*$/Du']], ['*' => __('admin.confirm.reason_missing')],
        );
        try {
            $work($request->user('admin'), $input['note'], $this->seenUntil($request));
        } catch (ServiceError $error) {
            return redirect()->to($back)->with('problem', __($error->errorCode === 'concert_changed' ? 'admin.confirm.changed' : 'admin.confirm.too_late'));
        }

        return redirect()->to($back)->with('done', __("admin.actions.{$action}.done"));
    }

    /** What a concert looked like on the page the moderator came from. */
    private function shown(Request $request): string
    {
        return self::text($request, 'shown');
    }

    private static function text(Request $request, string $field): string
    {
        $value = $request->input($field);

        return is_string($value) ? $value : '';
    }

    /** When the moderator opened the page with the reports. What came in later must not be closed unseen. */
    private function seenUntil(Request $request): Carbon
    {
        try {
            $seen = Carbon::parse(self::text($request, 'seen') ?: 'now');
        } catch (Throwable) {
            $seen = now();
        }

        return $seen->min(now());
    }
}
