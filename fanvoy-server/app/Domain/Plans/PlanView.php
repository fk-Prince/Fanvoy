<?php

declare(strict_types=1);

namespace App\Domain\Plans;

use App\Models\Plan;
use App\Support\Iso;

/** Only for the person whose plan it is. */
final class PlanView
{
    /** @return array<string, mixed> */
    public static function of(Plan $plan): array
    {
        return [
            'id' => $plan->id, 'userId' => $plan->user_id, 'concertId' => $plan->concert_id, 'status' => $plan->status,
            'ticketStatus' => $plan->ticket_status,
            'ticketSection' => $plan->ticket_section,
            'originCity' => $plan->origin_city,
            'originCountry' => $plan->origin_country,
            'arrivalDate' => Iso::date($plan->arrival_date),
            'departureDate' => Iso::date($plan->departure_date),
            'budget' => $plan->budget_minor === null ? null : ['minor' => $plan->budget_minor, 'currency' => $plan->budget_currency],
            'needs' => $plan->needs,
            'room' => $plan->room_type === null ? null : ['type' => $plan->room_type, 'gender' => $plan->room_gender],
            'ageRange' => ['min' => $plan->age_min, 'max' => $plan->age_max],
            'createdAt' => Iso::instant($plan->created_at), 'updatedAt' => Iso::instant($plan->updated_at),
        ];
    }
}
