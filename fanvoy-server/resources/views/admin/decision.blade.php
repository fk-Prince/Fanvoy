<p class="written">{{ __('admin.log.reason') }} {{ $decision->note }}</p>
<p class="muted">{{ $admins[$decision->admin_id] ?? __('admin.former_moderator') }}, @include('admin.time', ['at' => $decision->created_at])</p>
