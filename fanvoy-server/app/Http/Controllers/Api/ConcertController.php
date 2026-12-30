<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Domain\Concerts\FanConcerts;
use App\Domain\Concerts\LocalTime;
use App\Domain\Concerts\Search;
use App\Http\Controllers\Controller;
use App\Models\Concert;
use App\Models\User;
use App\Support\ServiceError;
use App\Views\ConcertView;
use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Str;

final class ConcertController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $date = fn (string $field, mixed $value, Closure $fail) => LocalTime::isDate($value) || $fail('invalid');
        $filter = $request->validate([
            'query' => ['nullable', 'string', 'max:200'],
            'placeType' => ['nullable', 'required_with:placeValue', 'in:city,country'],
            'placeValue' => ['nullable', 'required_with:placeType', 'string', 'max:80'],
            'from' => ['nullable', $date],
            'to' => ['nullable', $date],
            'kind' => ['nullable', 'in:single,festival'],
        ]);
        $concerts = Search::find([
            'query' => $filter['query'] ?? '', 'placeType' => $filter['placeType'] ?? null, 'placeValue' => $filter['placeValue'] ?? null,
            'from' => $filter['from'] ?? null, 'to' => $filter['to'] ?? null, 'kind' => $filter['kind'] ?? null,
        ]);

        return new JsonResponse(ConcertView::many($concerts, $this->viewerId()));
    }

    public function places(): JsonResponse
    {
        return new JsonResponse(Search::places());
    }

    public function show(string $id): JsonResponse
    {
        $concert = Str::isUuid($id) ? Concert::query()->find($id) : null;

        return new JsonResponse(ConcertView::of($concert ?? throw new ServiceError('not_found'), $this->viewerId()));
    }

    public function store(Request $request): JsonResponse
    {
        $viewerId = $request->user()->id;
        [$concert, $isNew] = FanConcerts::add($viewerId, $request->json()->all());

        return new JsonResponse(['concert' => ConcertView::of($concert, $viewerId), 'isNew' => $isNew]);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $viewerId = $request->user()->id;

        return new JsonResponse(ConcertView::of(FanConcerts::update($viewerId, $id, $request->json()->all()), $viewerId));
    }

    /** On public pages a token is welcome but not needed. A wrong one, or a suspended account, counts as a guest. */
    private function viewerId(): ?string
    {
        $user = Auth::guard('sanctum')->user();

        return $user instanceof User && $user->suspended_at === null ? $user->id : null;
    }
}
