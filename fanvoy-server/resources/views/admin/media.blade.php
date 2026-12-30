{{-- Closed at first, because it can be disturbing. Nothing is loaded before someone opens it, so the video names no poster. --}}
<details class="media">
    <summary>{{ __('admin.report.show_media.'.($media['kind'] ?? 'video')) }}</summary>
    <p class="muted">{{ __('admin.report.media_hint') }}</p>
    @if ($media === null)
        <p class="muted">{{ __('admin.report.media_gone') }}</p>
    @elseif ($media['kind'] === 'photo')
        <img src="{{ route('admin.report-media', $report->id) }}" alt="{{ __('admin.report.media.photo') }}" loading="lazy">
    @else
        <video src="{{ route('admin.report-media', $report->id) }}" aria-label="{{ __('admin.report.media.video') }}" controls playsinline preload="none"></video>
    @endif
    @if ($still !== null)
        <p class="muted">{{ __('admin.report.still_hint') }}</p>
        <img src="{{ route('admin.report-media-still', $report->id) }}" alt="{{ __('admin.report.media.still') }}" loading="lazy">
    @endif
</details>
