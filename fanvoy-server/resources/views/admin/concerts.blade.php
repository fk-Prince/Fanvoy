@extends('admin.layout')
@section('title', __('admin.concerts.title'))

@section('content')
    <h1>{{ $search === '' ? __('admin.concerts.title') : __('admin.concerts.results', ['text' => $search]) }}</h1>
    @if ($search === '')
        <p class="muted">{{ __('admin.concerts.intro') }}</p>
    @else
        <p><a href="{{ route('admin.concerts') }}">{{ __('admin.concerts.all') }}</a></p>
    @endif

    <form class="search" role="search" method="get" action="{{ route('admin.concerts') }}">
        <label for="q">{{ __('admin.concerts.search') }}</label>
        <p class="muted" id="q-hint">{{ __('admin.concerts.search_hint') }}</p>
        <div>
            <input id="q" name="q" type="search" value="{{ $search }}" maxlength="80" aria-describedby="q-hint">
            <button>{{ __('admin.concerts.search_button') }}</button>
        </div>
    </form>

    @if ($concerts->isEmpty())
        <p class="empty">{{ __($search === '' ? 'admin.concerts.empty' : 'admin.concerts.no_results') }}</p>
    @else
        <ul class="rows">
            @foreach ($concerts as $concert)
                <li>
                    <h2><a href="{{ route('admin.concert', $concert->id) }}">{{ \App\Views\ConcertView::name($concert) }}</a></h2>
                    <p>{{ $concert->venue->name }}, {{ $concert->venue->city }}, {{ $concert->venue->country }}</p>
                    <p class="muted">@include('admin.local-time', ['at' => $concert->starts_at, 'zone' => $concert->venue->time_zone])</p>
                    @if ($concert->open_reports > 0 || $concert->ends_at->isPast() || $concert->checked || $search !== '')
                        <ul class="tags">
                            @if ($concert->open_reports > 0)
                                <li class="bad">{{ trans_choice('admin.concerts.open_reports', $concert->open_reports) }}</li>
                            @endif
                            @if ($concert->ends_at->isPast())
                                <li>{{ __('admin.concerts.past') }}</li>
                            @endif
                            @if ($search !== '' || $concert->checked)
                                <li>{{ __("admin.concert.states.{$concert->status}") }}</li>
                                <li>{{ __('admin.concert.states.'.($concert->checked ? 'checked' : 'unchecked')) }}</li>
                            @endif
                        </ul>
                    @endif
                </li>
            @endforeach
        </ul>
        @if ($search === '')
            @include('admin.pages', ['list' => $concerts])
        @endif
    @endif
@endsection
