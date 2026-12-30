<?php

declare(strict_types=1);

namespace App\Http\Controllers\AdminApi;

use App\Domain\Admin\Health;
use App\Domain\Admin\Overview;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;

final class OverviewController extends Controller
{
    public function overview(): JsonResponse
    {
        return new JsonResponse(Overview::get());
    }

    public function health(): JsonResponse
    {
        return new JsonResponse(Health::get());
    }
}
