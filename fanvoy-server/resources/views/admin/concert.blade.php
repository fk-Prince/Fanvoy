@extends('admin.layout')
@php
    $name = \App\Views\ConcertView::name($concert);
    $venue = $concert->venue;
    // The same check as when a fan adds it, so nothing that could mislead a browser becomes a link here.
    $link = \App\Domain\Concerts\OfficialLink::clean($concert->official_url);
    $host = $link === null ? null : parse_url($link, PHP_URL_HOST);
@endphp
@section('title', $name)

@section('content')
    <p class="kind">{{ __('admin.types.concert') }}</p>
    <h1>{{ $name }}</h1>
    <ul class="tags">
        <li>{{ __('admin.concert.states.'.($concert->removed_at !== null ? 'removed' : ($concert->checked ? 'checked' : 'unchecked'))) }}</li>
        <li>{{ __("admin.concert.states.{$concert->status}") }}</li>
        @if ($open > 0)
            <li class="bad">{{ trans_choice('admin.concerts.open_reports', $open) }}</li>
        @endif
    </ul>

    <dl class="facts">
        <div><dt>{{ __('admin.concert.artists') }}</dt><dd>{{ $concert->artists->pluck('name')->join(', ') }}</dd></div>
        <div>
            <dt>{{ __('admin.concert.venue') }}</dt>
            <dd>
                {{ $venue->name }}<br>
                <a href="https://www.openstreetmap.org/?mlat={{ $venue->latitude }}&amp;mlon={{ $venue->longitude }}#map=17/{{ $venue->latitude }}/{{ $venue->longitude }}" target="_blank" rel="noopener noreferrer nofollow">{{ __('admin.concert.map') }}</a>
                <p class="muted">{{ __('admin.concert.map_hint') }}</p>
            </dd>
        </div>
        <div><dt>{{ __('admin.concert.city') }}</dt><dd>{{ $venue->city }}, {{ $venue->country }}</dd></div>
        <div>
            <dt>{{ __('admin.concert.starts') }}</dt>
            <dd>@include('admin.local-time', ['at' => $concert->starts_at, 'zone' => $venue->time_zone])<p class="muted">{{ __('admin.concert.zone', ['zone' => $venue->time_zone]) }}</p></dd>
        </div>
        <div><dt>{{ __('admin.concert.ends') }}</dt><dd>@include('admin.local-time', ['at' => $concert->ends_at, 'zone' => $venue->time_zone])</dd></div>
        <div>
            <dt>{{ __('admin.concert.link') }}</dt>
            <dd class="written">@if ($link === null){{ $concert->official_url }}<p class="muted">{{ __('admin.concert.link_bad') }}</p>@else<a href="{{ $link }}" target="_blank" rel="noopener noreferrer nofollow">{{ $link }}</a><p class="muted">{{ __('admin.concert.link_hint', ['host' => $host]) }}</p>@endif</dd>
        </div>
        <div>
            <dt>{{ __('admin.concert.interest') }}</dt>
            <dd>{{ trans_choice('admin.concert.plans', $plans) }}, {{ trans_choice('admin.concert.groups', $groups) }}</dd>
        </div>
    </dl>
    @if ($total > 0)
        <p><a href="{{ route('admin.report', ['concert', $concert->id]) }}">{{ __('admin.concert.reports') }} ({{ $total }})</a></p>
    @endif

    @if ($actions === [])
        <p class="muted">{{ __('admin.concert.nothing') }}</p>
    @else
        @include('admin.actions', ['prefix' => 'concert_', 'url' => fn ($action) => route('admin.concert.action', [$concert->id, $action, 'seen' => now()->format('Y-m-d\TH:i:s.uP'), 'shown' => $shown])])
    @endif

    <section aria-labelledby="decisions">
        <h2 id="decisions">{{ __('admin.report.decisions') }}</h2>
        @if ($decisions->isEmpty())
            <p class="muted">{{ __('admin.report.no_decisions') }}</p>
        @else
            @include('admin.decisions')
        @endif
    </section>
@endsection
