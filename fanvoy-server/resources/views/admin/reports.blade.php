@extends('admin.layout')
@section('title', __('admin.reports.title'))

@section('content')
    <h1>{{ __('admin.reports.title') }}</h1>
    <nav class="tabs" aria-label="{{ __('admin.reports.filter') }}">
        @foreach ($counts as $name => $count)
            <a href="{{ route('admin.reports', ['status' => $name]) }}" @if ($name === $status) aria-current="page" @endif>{{ __("admin.statuses.{$name}") }} ({{ $count }})</a>
        @endforeach
    </nav>

    @if ($targets->isEmpty())
        <p class="empty">{{ __("admin.reports.empty.{$status}") }}</p>
    @else
        <ul class="rows">
            @foreach ($targets as $row)
                <li>
                    <p class="kind">{{ __("admin.types.{$row['type']}") }}</p>
                    <h2><a href="{{ route('admin.report', [$row['type'], $row['id'] === '' ? \App\Http\Controllers\Admin\ReportController::NO_ID : $row['id']]) }}">
                        @include('admin.target-name', ['type' => $row['type'], 'name' => $row['name']])
                    </a></h2>
                    <ul class="tags">
                        @foreach ($row['reasons'] as $reason)
                            <li>@include('admin.reason', ['type' => $row['type']])</li>
                        @endforeach
                    </ul>
                    <p class="muted">
                        {{ trans_choice('admin.reports.count', $row['total']) }}
                        @if ($row['people'] > 0) {{ trans_choice('admin.reports.people', $row['people']) }}. @else. @endif
                        {{ __('admin.reports.newest') }} @include('admin.time', ['at' => $row['newest']])
                    </p>
                    @if ($row['erasedOn'] !== null)
                        <p><strong>{{ __('admin.reports.erased_on') }} @include('admin.time', ['at' => $row['erasedOn']])</strong></p>
                    @endif
                </li>
            @endforeach
        </ul>
        @include('admin.pages', ['list' => $targets])
    @endif
@endsection
