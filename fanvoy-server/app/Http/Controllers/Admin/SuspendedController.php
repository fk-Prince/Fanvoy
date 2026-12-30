<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin;

use App\Domain\Accounts\SuspensionFingerprints;
use App\Domain\Safety\Moderation;
use App\Http\Controllers\Controller;
use App\Models\Admin;
use App\Models\User;
use Illuminate\Contracts\View\View;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

/** People who are suspended now, and those who deleted their account while they were. Nobody else can be listed. */
final class SuspendedController extends Controller
{
    use Decides;

    public function index(): View
    {
        return view('admin.suspended', [
            'people' => User::query()->whereNotNull('suspended_at')->orderByDesc('suspended_at')->orderBy('id')->paginate(20)->withQueryString(),
            'deleted' => SuspensionFingerprints::people(),
        ]);
    }

    public function confirm(Request $request, string $user): View
    {
        return $this->confirmPage('lift', route('admin.suspended'), ['name' => (string) $this->find($user)->display_name], $request);
    }

    public function lift(Request $request, string $user): RedirectResponse
    {
        $person = $this->find($user);

        return $this->decide($request, 'lift', route('admin.suspended'), fn (Admin $admin, string $note) => Moderation::lift($admin, $person, $note));
    }

    public function confirmDeleted(Request $request, string $label): View
    {
        abort_unless(SuspensionFingerprints::has($label), 404);

        return $this->confirmPage('lift_deleted', route('admin.suspended'), ['name' => $label], $request);
    }

    public function liftDeleted(Request $request, string $label): RedirectResponse
    {
        return $this->decide($request, 'lift_deleted', route('admin.suspended'), fn (Admin $admin, string $note) => Moderation::liftDeleted($admin, $label, $note));
    }

    private function find(string $id): User
    {
        abort_unless(Str::isUuid($id), 404);

        return User::query()->whereNotNull('suspended_at')->findOrFail($id);
    }
}
