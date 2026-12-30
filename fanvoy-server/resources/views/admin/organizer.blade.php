{{-- Who organized the group when this report came in. By now it can be someone else, who has nothing to do with it. --}}
@if ($organizer['suspended'])
    <p class="note bad">{{ __('admin.report.organizer_suspended') }}</p>
@endif
@if ($organizer['user'] !== null && is_array($evidence) && $organizer['name'] !== ($evidence['organizer'] ?? null))
    <p class="muted">{{ __('admin.report.organizer_renamed', ['name' => $organizer['name']]) }}</p>
@endif
@if ($organizer['reported'])
    <p><a href="{{ route('admin.report', ['user', $organizer['id']]) }}">{{ __('admin.report.person_reports', ['name' => $organizer['name']]) }}</a></p>
@endif
@if ($organizer['action'] !== null)
    <p class="act"><a class="button" href="{{ $url($organizer['action'], $organizer) }}">{{ __("admin.actions.{$organizer['action']}.open", ['name' => $organizer['name']]) }}</a></p>
@endif
