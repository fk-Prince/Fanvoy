<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Domain\Safety\Reporting;
use App\Domain\Safety\ReportTarget;
use App\Http\Controllers\Controller;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Validation\Rule;

final class ReportController extends Controller
{
    public function store(Request $request): Response
    {
        // An empty text arrives as null, which is fine here. A missing one is not. PostgreSQL stores neither a zero byte nor what
        // is not UTF-8, which a form can hold. With `u` that matches nothing.
        $text = ['present', 'nullable', 'string', 'regex:/^[^\x00]*$/Du'];
        $input = $request->validate([
            'targetType' => ['required', 'string', Rule::in(ReportTarget::TYPES)],
            'targetId' => $text,
            'reason' => ['required', 'string', Rule::in(Reporting::REASONS)],
            'details' => [...$text, 'max:1000'],
        ]);
        Reporting::store(
            $request->user(), new ReportTarget($input['targetType'], $input['targetId'] ?? ''), $input['reason'], $input['details'] ?? '',
        );

        return response()->noContent();
    }
}
