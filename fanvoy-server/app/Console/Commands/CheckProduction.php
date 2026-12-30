<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Support\ProductionCheck;
use Illuminate\Console\Command;

/** Says in plain words what is not ready for real people yet. Fails while there is a problem, so a deployment can stop there. */
final class CheckProduction extends Command
{
    protected $signature = 'fanvoy:production-check';

    protected $description = 'Check whether this server is set up safely for real people';

    public function handle(): int
    {
        $results = ProductionCheck::run();
        foreach ($results as ['level' => $level, 'text' => $text]) {
            $line = __("production.levels.{$level}").'  '.$text;
            match ($level) {
                ProductionCheck::PROBLEM => $this->error($line),
                ProductionCheck::WARNING => $this->warn($line),
                default => $this->line($line),
            };
        }
        $count = array_count_values(array_column($results, 'level'));
        $problems = $count[ProductionCheck::PROBLEM] ?? 0;
        $this->newLine();
        $this->line(__('production.total', ['problems' => $problems, 'warnings' => $count[ProductionCheck::WARNING] ?? 0, 'passed' => $count[ProductionCheck::PASS] ?? 0]));
        $this->line(__('production.not_seen'));

        return $problems === 0 ? self::SUCCESS : self::FAILURE;
    }
}
