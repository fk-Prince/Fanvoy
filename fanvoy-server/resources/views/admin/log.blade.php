@extends('admin.layout')
@section('title', __('admin.log.title'))

@section('content')
    <h1>{{ __('admin.log.title') }}</h1>
    <p class="muted">{{ __('admin.log.intro') }}</p>
    @if ($decisions->isEmpty())
        <p class="empty">{{ __('admin.log.empty') }}</p>
    @else
        <ul class="rows">
            @foreach ($decisions as $decision)
                @php
                    $key = "{$decision->target_type}:{$decision->target_id}";
                    $url = match (true) {
                        $decision->target_type === 'concert' && isset($names[$key]) => route('admin.concert', $decision->target_id),
                        isset($reported[$key]) => route('admin.report', [$decision->target_type, $decision->target_id ?: \App\Http\Controllers\Admin\ReportController::NO_ID]),
                        default => null,
                    };
                @endphp
                <li>
                    <h2>{{ __("admin.actions.{$decision->action}.log") }}</h2>
                    <p>
                        @if ($url === null)
                            @include('admin.target-name', ['type' => $decision->target_type, 'name' => $names[$key] ?? null])
                        @else
                            <a href="{{ $url }}">@include('admin.target-name', ['type' => $decision->target_type, 'name' => $names[$key] ?? null])</a>
                        @endif
                    </p>
                    @include('admin.decision')
                </li>
            @endforeach
        </ul>
        @include('admin.pages', ['list' => $decisions])
    @endif
@endsection
