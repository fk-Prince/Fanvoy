<?php

declare(strict_types=1);

namespace Database\Factories;

use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;

/** @extends Factory<User> A made-up adult with a profile. */
class UserFactory extends Factory
{
    protected $model = User::class;

    public function definition(): array
    {
        return [
            'email' => fake()->unique()->safeEmail(),
            'profile_completed_at' => now(),
            'display_name' => fake()->firstName(),
            'birth_date' => now()->subYears(25)->subDays(10)->toDateString(),
            'home_city' => 'Lisbon',
            'home_country' => 'PT',
            'languages' => ['en'],
        ];
    }

    public function withoutProfile(): static
    {
        return $this->state([
            'profile_completed_at' => null, 'display_name' => null, 'birth_date' => null, 'home_city' => null,
            'home_country' => null, 'languages' => [],
        ]);
    }

    public function aged(int $years): static
    {
        return $this->state(['birth_date' => now()->subYears($years)->subDays(10)->toDateString()]);
    }
}
