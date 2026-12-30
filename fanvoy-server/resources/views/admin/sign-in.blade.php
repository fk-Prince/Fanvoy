@extends('admin.layout')
@section('title', __('admin.sign_in.title'))

@section('content')
    <div class="narrow">
        <h1>{{ __('admin.sign_in.title') }}</h1>
        <p class="muted">{{ __('admin.sign_in.hint') }}</p>
        @if ($errors->any())
            <p class="note bad" role="alert" id="problem">{{ $errors->first() }}</p>
        @endif
        <form method="post" action="{{ route('admin.sign-in') }}">
            @csrf
            <div class="field">
                <label for="email">{{ __('admin.sign_in.email') }}</label>
                <input id="email" name="email" type="email" value="{{ old('email') }}" required autocomplete="username" autofocus @if ($errors->any()) aria-describedby="problem" @endif>
            </div>
            <div class="field">
                <label for="password">{{ __('admin.sign_in.password') }}</label>
                <input id="password" name="password" type="password" required autocomplete="current-password">
            </div>
            <button class="main">{{ __('admin.sign_in.button') }}</button>
        </form>
    </div>
@endsection
