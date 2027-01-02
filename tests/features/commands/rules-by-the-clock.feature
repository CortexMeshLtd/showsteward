Feature: Rules that run by the clock

  @screen @77/timer-rules
  Scenario: A timer can run every so often, at a time of day, or once
    Given I have the rule "Tea" open
    When I add the trigger "On a timer"
    Then I can choose these for "When the timer runs":
      | choice           |
      | Every            |
      | At a time of day |
      | Once             |
    And the page says "It runs whether or not you are live; add the check The stream is live to run it only then."
    When I choose "At a time of day"
    And I set "At what time" to "19:30"
    Then "On a timer" says "every day at 19:30"
    When I press "Saturday"
    And I press "Sunday"
    Then "On a timer" says "on weekdays at 19:30"
    When I choose "Once"
    And I set "On what date" to "1 June 2020"
    Then the page says "That time has passed, so it won't run. Choose a later one."
    When I set "On what date" to "1 June 2030"
    Then "On a timer" says "once, on Saturday 1 June 2030 at 19:30"

  @core @commands/live-or-not @commands/only-on-my-days
  Scenario: Rules run at their time on the days I chose, whether I am live or not
    Given I am live
    And it is "Friday 19:29"
    And I have these rules:
      | name     | trigger              |
      | Every    | Every day at 19:30   |
      | Weekdays | On weekdays at 19:30 |
    When 1 minute passes
    Then the rule "Every" runs 1 time
    And the rule "Weekdays" runs 1 time
    When my stream ends
    And 1 day passes
    Then the rule "Every" runs 2 times
    And the rule "Weekdays" runs 1 time
    When 2 days pass
    Then the rule "Every" runs 4 times
    And the rule "Weekdays" runs 2 times

  @screen @commands/one-day-at-least
  Scenario: A rule at a time of day always has a day to run on
    Given I have the rule "Tea" open
    When I add the trigger "On a timer"
    And I choose "At a time of day"
    And I press "Monday"
    And I press "Tuesday"
    And I press "Wednesday"
    And I press "Thursday"
    And I press "Friday"
    And I press "Saturday"
    Then "On a timer" says "on Sunday at 19:00"
    When I press "Sunday"
    Then "On a timer" says "on Sunday at 19:00"

  @core @commands/once-and-never-again @commands/time-moved-later
  Scenario: A one-off I move to a later time runs then, and never again
    Given it is "Friday 19:00"
    And I have the rule "Party", with:
      | what    | is                   |
      | Trigger | Once, today at 20:00 |
    When I change the rule "Party" to have:
      | what    | is                   |
      | Trigger | Once, today at 21:15 |
    And 134 minutes pass
    Then the rule "Party" doesn't run
    When 1 minute passes
    Then the rule "Party" runs 1 time
    When 3 days pass
    Then the rule "Party" runs 1 time

  @core @commands/asleep-at-the-time
  Scenario: My computer was asleep when a rule was due
    Given it is "Friday 19:00"
    And I have the rule "Tea", with:
      | what    | is                 |
      | Trigger | Every day at 19:30 |
    When my computer sleeps until "Friday 19:33"
    Then the rule "Tea" runs 1 time
    When my computer sleeps until "Saturday 19:40"
    Then the rule "Tea" runs 1 time
    When it is "Sunday 19:30"
    Then the rule "Tea" runs 2 times
