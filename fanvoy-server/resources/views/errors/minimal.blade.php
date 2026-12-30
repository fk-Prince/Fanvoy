@extends('admin.layout')
@section('content')
    @php($status = isset($exception) ? $exception->getStatusCode() : 500)
    <div class="narrow">
        <h1>{{ __('admin.errors.title') }}</h1>
        <p>{{ __('admin.errors.'.match ($status) { 404 => 'missing', 419 => 'expired', default => 'other' }) }}</p>
        <p><a href="{{ route('admin.reports') }}">{{ __('admin.errors.home') }}</a></p>
    </div>
@endsection
