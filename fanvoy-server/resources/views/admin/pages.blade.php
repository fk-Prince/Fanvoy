@if ($list->hasPages())
    <nav class="pages" aria-label="{{ __('admin.pages.label') }}">
        @if ($list->previousPageUrl())
            <a rel="prev" href="{{ $list->previousPageUrl() }}">{{ __('admin.pages.earlier') }}</a>
        @endif
        <span class="muted">{{ __('admin.pages.where', ['current' => $list->currentPage(), 'last' => $list->lastPage()]) }}</span>
        @if ($list->hasMorePages())
            <a rel="next" href="{{ $list->nextPageUrl() }}">{{ __('admin.pages.later') }}</a>
        @endif
    </nav>
@endif
