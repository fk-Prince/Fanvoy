@extends('admin.layout')
@section('title', __('admin.suspended.title'))

@section('content')
    <h1>{{ __('admin.suspended.title') }}</h1>
    <p class="muted">{{ __('admin.suspended.intro') }}</p>
    @if ($people->isEmpty())
        <p class="empty">{{ __('admin.suspended.empty') }}</p>
    @else
        <ul class="rows">
            @foreach ($people as $person)
                <li>
                    <h2>{{ $person->display_name }}</h2>
                    <p class="muted">{{ __('admin.suspended.since') }} @include('admin.time', ['at' => $person->suspended_at])</p>
                    <p><a class="button" href="{{ route('admin.lift', $person->id) }}">{{ __('admin.actions.lift.open') }}<span class="unseen">: {{ $person->display_name }}</span></a></p>
                </li>
            @endforeach
        </ul>
        @include('admin.pages', ['list' => $people])
    @endif
    @if ($deleted->isNotEmpty())
        <h2>{{ __('admin.suspended.deleted_title') }}</h2>
        <p class="muted">{{ __('admin.suspended.deleted_intro') }}</p>
        <ul class="rows">
            @foreach ($deleted as $person)
                <li>
                    <h3>{{ $person->person }}</h3>
                    @if ($person->labels !== $person->person)
                        <p class="muted">{{ __('admin.suspended.same_person', ['names' => str_replace(',', ', ', $person->labels)]) }}</p>
                    @endif
                    <p class="muted">{{ __('admin.suspended.since') }} @include('admin.time', ['at' => \Illuminate\Support\Carbon::parse($person->suspended_at)])</p>
                    <p><a class="button" href="{{ route('admin.lift-deleted', $person->person) }}">{{ __('admin.actions.lift_deleted.open') }}<span class="unseen">: {{ $person->person }}</span></a></p>
                </li>
            @endforeach
        </ul>
        @include('admin.pages', ['list' => $deleted])
    @endif
@endsection
