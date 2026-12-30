<ul class="rows">
    @foreach ($decisions as $decision)
        <li>
            <h3>{{ __("admin.actions.{$decision->action}.log") }}</h3>
            @include('admin.decision')
        </li>
    @endforeach
</ul>
