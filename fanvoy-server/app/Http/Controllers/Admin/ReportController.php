<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin;

use App\Domain\Safety\DeletedPeople;
use App\Domain\Safety\ReportCase;
use App\Domain\Safety\ReportQueue;
use App\Domain\Safety\ReportTarget;
use App\Http\Controllers\Controller;
use App\Models\Admin;
use App\Models\ModerationAction;
use App\Models\Report;
use Illuminate\Contracts\View\View;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

final class ReportController extends Controller
{
    use Decides;

    public const string NO_ID = ReportCase::NO_ID;

    public function index(Request $request): View
    {
        $status = $request->query('status');
        $status = in_array($status, ReportQueue::STATUSES, true) ? $status : 'received';

        return view('admin.reports', ['status' => $status, 'counts' => ReportQueue::counts(), 'targets' => ReportQueue::page($status)]);
    }

    public function show(string $type, string $id): View
    {
        $case = $this->find($type, $id);
        $target = $case->target;
        $people = $case->people();
        $decisions = ModerationAction::query()->where(fn ($q) => $q->where('target_type', $target->type)->where('target_id', $target->id))
            ->orWhere(fn ($q) => $q->where('target_type', 'user')->whereIn('target_id', array_keys($people)));
        // A group can have had several organizers, so there each report names its own.
        $person = $type === 'group' ? null : (array_values($people)[0] ?? null);
        $reports = $target->reports()->orderByDesc('created_at')->orderByDesc('id')->paginate(20);

        return view('admin.report', [
            'target' => $target,
            'name' => ReportQueue::names([$target])["{$target->type}:{$target->id}"] ?? null,
            'person' => $person,
            'photo' => $case->photo(),
            'reports' => $reports,
            'organizers' => $type === 'group' ? $reports->mapWithKeys(fn (Report $r): array => [$r->id => $people[ReportTarget::author($r)] ?? null])->all() : [],
            'erasedOn' => DeletedPeople::erasedOn($reports->pluck('id')->all()),
            'actions' => $case->actions(),
            'decisions' => $decisions->orderByDesc('created_at')->limit(50)->get(),
            'admins' => Admin::query()->pluck('name', 'id'),
        ]);
    }

    public function confirm(Request $request, string $type, string $id, string $action): View|RedirectResponse
    {
        $case = $this->find($type, $id);
        $back = route('admin.report', [$type, $id]);
        if (! in_array($action, ReportCase::ABOUT_A_PERSON, true)) {
            return in_array($action, $case->actions(), true)
                ? $this->confirmPage($action, $back, [], $request) : redirect()->to($back)->with('problem', __('admin.confirm.too_late'));
        }
        $person = $case->people()[self::text($request, 'person')] ?? null;
        if ($person === null || $person['action'] !== $action) {
            return redirect()->to($back)->with('problem', __($person === null ? 'admin.confirm.other_person' : 'admin.confirm.too_late'));
        }

        return $this->confirmPage($action, $back, ['name' => $person['name']], $request, $person['id']);
    }

    public function act(Request $request, string $type, string $id, string $action): RedirectResponse
    {
        $case = $this->find($type, $id);
        abort_unless(in_array($action, ReportCase::ACTIONS, true), 404);
        $back = route('admin.report', [$type, $id]);
        $person = self::text($request, 'person');
        if (in_array($action, ReportCase::ABOUT_A_PERSON, true) && ! $case->isAbout($action, $person)) {
            return redirect()->to($back)->with('problem', __('admin.confirm.other_person'));
        }

        return $this->decide($request, $action, $back, fn (Admin $admin, string $note, Carbon $seen) => $case->act($admin, $action, $note, $seen, $person));
    }

    private function find(string $type, string $id): ReportCase
    {
        return ReportCase::find($type, $id) ?? abort(404);
    }
}
