@php
    $media = \App\Domain\Safety\ReportMedia::of($report);
    $still = \App\Domain\Safety\ReportMedia::still($report);
    $home = $evidence ? implode(', ', array_filter([$evidence['city'] ?? null, $evidence['country'] ?? null])) : '';
@endphp
@if ($evidence === false)
    <p class="note bad">{{ __('admin.report.evidence_unreadable') }}</p>
    @if ($media !== null || $still !== null)
        @include('admin.media')
    @endif
@elseif ($evidence !== null && array_keys($evidence) !== ['detailsErased'])
    <h4>{{ __('admin.report.evidence') }}</h4>
    @isset($evidence['erased'])
        <p class="muted">{{ __('admin.report.erased') }}</p>
    @endisset
    <dl>
        @foreach (['groupName', 'concert', 'name', 'about', 'age', 'organizer', 'members', 'startsAt', 'link'] as $field)
            @if (filled($evidence[$field] ?? null))
                <div><dt>{{ __("admin.evidence.{$field}") }}</dt><dd class="written">{{ $evidence[$field] }}</dd></div>
            @endif
        @endforeach
        @if ($home !== '')
            <div>
                <dt>{{ __(isset($evidence['venue']) ? 'admin.evidence.place' : 'admin.evidence.home') }}</dt>
                <dd>{{ isset($evidence['venue']) ? "{$evidence['venue']}, {$home}" : $home }}</dd>
            </div>
        @endif
    </dl>
    @isset($evidence['messages'])
        <h4>{{ __('admin.evidence.chat') }}</h4>
        <ol class="chat">
            @foreach ($evidence['messages'] as $line)
                <li @if ($line['reported']) class="reported" @endif>
                    @if ($line['reported'])
                        <p class="kind">{{ __('admin.evidence.reported') }}</p>
                    @endif
                    <p><strong>{{ $line['from'] }}</strong> <span class="muted">@include('admin.time', ['at' => \Illuminate\Support\Carbon::parse($line['at'])])</span></p>
                    @isset($line['erased'])
                        <p class="muted">{{ __('admin.report.erased_text') }}</p>
                    @else
                        @isset($line['media'])
                            <p class="muted">{{ __("admin.evidence.media.{$line['media']}") }}</p>
                        @endisset
                        @if ($line['text'] !== '')
                            <p class="written">{{ $line['text'] }}</p>
                        @endif
                        @if ($line['reported'] && ($media !== null || $still !== null))
                            @include('admin.media')
                        @elseif ($line['reported'] && isset($line['media']))
                            <p class="muted">{{ __('admin.report.media_gone') }}</p>
                        @endif
                    @endisset
                </li>
            @endforeach
        </ol>
    @endisset
@endif
