<section aria-labelledby="actions">
    <h2 id="actions">{{ __('admin.report.actions') }}</h2>
    <ul class="choices">
        @foreach ($actions as $action)
            <li><a class="button {{ $loop->first ? 'main' : '' }}" href="{{ $url($action) }}">{{ __("admin.actions.{$prefix}{$action}.open", ['name' => $name]) }}</a></li>
        @endforeach
    </ul>
</section>
