<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin;

use App\Domain\Safety\ConcertReview;
use App\Domain\Safety\ReportTarget;
use App\Http\Controllers\Controller;
use App\Models\Admin;
use App\Models\Concert;
use App\Models\ModerationAction;
use App\Views\ConcertView;
use Illuminate\Contracts\View\View;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

final class ConcertController extends Controller
{
    use Decides;

    public function index(Request $request): View
    {
        $query = $request->query('q');
        $search = is_string($query) && mb_check_encoding($query, 'UTF-8') ? Str::limit(str_replace("\0", '', trim($query)), 80, '') : '';

        return view('admin.concerts', [
            'search' => $search,
            'concerts' => $search === '' ? ConcertReview::waiting() : ConcertReview::search($search),
        ]);
    }

    public function show(string $concert): View
    {
        $found = $this->find($concert);
        $reports = (new ReportTarget('concert', $found->id))->reports();

        return view('admin.concert', [
            'concert' => $found,
            'plans' => $found->plans()->where('status', 'active')->count(),
            'groups' => $found->groups()->where('status', '<>', 'closed')->count(),
            'open' => (clone $reports)->where('status', '<>', 'closed')->count(),
            'total' => $reports->count(),
            'actions' => ConcertReview::actionsFor($found),
            'shown' => ConcertReview::fingerprint($found),
            'decisions' => ModerationAction::query()->where('target_type', 'concert')->where('target_id', $found->id)
                ->orderByDesc('created_at')->limit(50)->get(),
            'admins' => Admin::query()->pluck('name', 'id'),
        ]);
    }

    public function confirm(Request $request, string $concert, string $action): View|RedirectResponse
    {
        $found = $this->find($concert);
        $back = route('admin.concert', $found->id);
        if (! in_array($action, ConcertReview::actionsFor($found), true)) {
            return redirect()->to($back)->with('problem', __('admin.confirm.too_late'));
        }

        if (! ConcertReview::isAsShown($found, $action, $this->shown($request))) {
            return redirect()->to($back)->with('problem', __('admin.confirm.changed'));
        }

        return $this->confirmPage("concert_{$action}", $back, ['name' => ConcertView::name($found)], $request);
    }

    public function act(Request $request, string $concert, string $action): RedirectResponse
    {
        abort_unless(in_array($action, ConcertReview::ACTIONS, true), 404);
        $found = $this->find($concert);

        return $this->decide(
            $request, "concert_{$action}", route('admin.concert', $found->id),
            fn (Admin $admin, string $note, Carbon $seen) => ConcertReview::decide($admin, $found->id, $action, $note, $seen, $this->shown($request)),
        );
    }

    private function find(string $id): Concert
    {
        abort_unless(Str::isUuid($id), 404);

        return Concert::query()->with(['venue', 'artists'])->findOrFail($id);
    }
}
