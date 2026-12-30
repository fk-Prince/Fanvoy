@extends('admin.layout')
@section('title', __('admin.types.'.$target->type))

@section('content')
    <p class="kind">{{ __("admin.types.{$target->type}") }}</p>
    <h1>@include('admin.target-name', ['type' => $target->type, 'name' => $name])</h1>

    @if ($person !== null && $person['suspended'])
        <p class="note bad">{{ __('admin.report.suspended') }}</p>
    @endif
    @if ($photo !== null)
        <figure><img src="{{ $photo }}" alt="{{ __('admin.report.photo') }}" width="160" height="160"><figcaption class="muted">{{ __('admin.report.photo') }}</figcaption></figure>
    @endif
    @if ($target->type === 'concert' && $name !== null)
        <p><a class="button main" href="{{ route('admin.concert', $target->id) }}">{{ __('admin.report.check_concert') }}</a></p>
    @endif
    @if ($person !== null && $person['reported'])
        <p><a href="{{ route('admin.report', ['user', $person['id']]) }}">{{ __('admin.report.person_reports', ['name' => $person['name']]) }}</a></p>
    @endif

    @php
        $url = fn (string $action, ?array $about = null): string => route('admin.report.action', array_filter([
            $target->type, $target->id === '' ? \App\Http\Controllers\Admin\ReportController::NO_ID : $target->id, $action,
            'seen' => now()->format('Y-m-d\TH:i:s.uP'), 'person' => $about['id'] ?? null,
        ]));
        $all = [...$actions, ...array_filter([$person['action'] ?? null])];
    @endphp
    @if ($all !== [])
        @include('admin.actions', ['prefix' => '', 'actions' => $all, 'name' => $person['name'] ?? null, 'url' => fn ($action) => $url($action, $person)])
    @endif

    <section aria-labelledby="reports">
        <h2 id="reports">{{ __('admin.report.reports') }}</h2>
        <ul class="rows">
            @foreach ($reports as $report)
                <li>
                    <h3>@include('admin.reason', ['type' => $target->type, 'reason' => $report->reason])</h3>
                    <p class="muted">{{ __("admin.statuses.{$report->status}") }}, @include('admin.time', ['at' => $report->created_at])</p>
                    @isset($erasedOn[$report->id])
                        <p class="note bad">{{ __('admin.report.erased_on') }} @include('admin.time', ['at' => $erasedOn[$report->id]])</p>
                    @endisset
                    @php($evidence = \App\Domain\Safety\Evidence::read($report))
                    @if ($report->details !== '')
                        <p class="written">{{ $report->details }}</p>
                    @else
                        <p class="muted">{{ __(isset($evidence['detailsErased']) ? 'admin.report.erased_details' : 'admin.report.no_details') }}</p>
                    @endif
                    @include('admin.evidence')
                    @isset($organizers[$report->id])
                        @include('admin.organizer', ['organizer' => $organizers[$report->id]])
                    @endisset
                </li>
            @endforeach
        </ul>
        @include('admin.pages', ['list' => $reports])
    </section>

    <section aria-labelledby="decisions">
        <h2 id="decisions">{{ __('admin.report.decisions') }}</h2>
        @if ($decisions->isEmpty())
            <p class="muted">{{ __('admin.report.no_decisions') }}</p>
        @else
            @include('admin.decisions')
        @endif
    </section>
@endsection
