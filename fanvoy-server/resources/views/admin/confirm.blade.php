@extends('admin.layout')
@section('title', __("admin.actions.{$action}.button"))

@section('content')
    <div class="narrow">
        <h1>{{ __("admin.actions.{$action}.title", $names) }}</h1>
        <p>{{ __("admin.actions.{$action}.body") }}</p>
        <form method="post" action="{{ url()->current() }}">
            @csrf
            <input type="hidden" name="seen" value="{{ $seen }}">
            @if ($shown !== '')
                <input type="hidden" name="shown" value="{{ $shown }}">
            @endif
            @if ($person !== null)
                <input type="hidden" name="person" value="{{ $person }}">
            @endif
            <div class="field">
                <label for="note">{{ __('admin.confirm.reason') }}</label>
                <p class="muted" id="hint">{{ __('admin.confirm.reason_hint') }}</p>
                @error('note')
                    <p class="note bad" role="alert" id="problem">{{ $message }}</p>
                @enderror
                <textarea id="note" name="note" rows="3" minlength="3" maxlength="500" required aria-describedby="hint @error('note') problem @enderror">{{ old('note') }}</textarea>
            </div>
            <div class="choices">
                <button class="main">{{ __("admin.actions.{$action}.button") }}</button>
                <a class="button" href="{{ $back }}">{{ __('admin.confirm.cancel') }}</a>
            </div>
        </form>
    </div>
@endsection
