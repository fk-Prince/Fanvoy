<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light dark">
    <title>@yield('title') · {{ __('admin.title') }}</title>
    <link rel="icon" href="/favicon.ico">
    <link rel="stylesheet" href="/admin.css?v={{ filemtime(public_path('admin.css')) }}">
</head>
<body>
    <a class="skip" href="#content">{{ __('admin.skip') }}</a>
    <header class="top">
        <div class="wide">
            <span class="brand"><img src="/fanvoy-symbol.svg" alt="" width="32" height="32">{{ __('admin.title') }}</span>
            @auth('admin')
                <form method="post" action="{{ route('admin.sign-out') }}">
                    @csrf
                    <button class="quiet">{{ __('admin.sign_out') }}</button>
                </form>
                <nav aria-label="{{ __('admin.nav.label') }}">
                    @foreach (['reports' => 'admin.report*', 'concerts' => 'admin.concert*', 'suspended' => ['admin.suspended', 'admin.lift'], 'log' => 'admin.log'] as $item => $pattern)
                        <a href="{{ route("admin.{$item}") }}" @if (request()->routeIs($pattern)) aria-current="page" @endif>{{ __("admin.nav.{$item}") }}</a>
                    @endforeach
                </nav>
            @endauth
        </div>
    </header>
    <main id="content" class="wide" tabindex="-1">
        @if (session('done'))
            <p class="note good" role="status">{{ session('done') }}</p>
        @endif
        @if (session('problem'))
            <p class="note bad" role="alert">{{ session('problem') }}</p>
        @endif
        @yield('content')
    </main>
</body>
</html>
