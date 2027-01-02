Feature: I am told when my recap is ready

  @core @59/recap-ready-on-dashboard @show/recap-ready-again-at-the-last-end
  Scenario: Ending the stream says so at once, and again for the whole stream if I came back
    Given I have been live for 3 hours
    And 14 people followed me
    When I press "Stop Streaming" in OBS
    Then I am told "Your recap is ready"
    And I am told "3 h, 14 new followers"
    When my stream comes back within 10 minutes
    And 5 minutes pass
    And I press "Stop Streaming" in OBS
    Then I am told "3 h 05 min, 14 new followers"

  @core @show/recap-waits-when-the-internet-drops
  Scenario: When the internet drops, it waits until the stream can't come back
    Given I am live
    When my stream drops
    And 9 minutes pass
    Then I am told nothing
    When 1 minute passes
    Then I am told "Your recap is ready"

  @screen @show/open-the-recap-from-the-dashboard @show/recap-message-goes-by-itself @show/recap-message-not-after-a-restart
  Scenario: The dashboard says it once for 30 seconds, and Open it shows the recap
    Given I am on the dashboard
    When my recap is ready
    Then I am told "Your recap is ready"
    When 30 seconds pass
    Then "Your recap is ready" closes
    When I close the dashboard
    And I open the dashboard
    Then I am not told anything
    When my recap is ready
    And I press "Open it"
    Then the Studio is open at "Recaps"
    And the newest recap is open

  @screen @show/recap-message-clear-of-the-running-order
  Scenario: The message covers none of the Running order's buttons
    Given my show "Friday" has the parts:
      | part          |
      | Starting soon |
      | Chat          |
      | Gameplay      |
      | Break         |
      | Boss fight    |
      | Viewer games  |
      | Ending        |
    And no show is running
    And my dashboard has:
      | left | right         |
      | Chat | Music         |
      | Chat | Running order |
    And I am on the dashboard
    When the dashboard is 1920 by 1080
    And my recap is ready
    Then I am told "Your recap is ready"
    And no message covers "Rehearse" or "Start show"

  @core @show/recap-still-ready-after-a-restart @show/when-studio-home-lets-it-go
  Scenario Outline: Studio Home says it, a restart or not, until I have dealt with it
    Given my recap is ready
    When ShowSteward restarts
    Then Studio Home says "Your recap is ready"
    When <what I do>
    Then Studio Home doesn't say "Your recap is ready"
    And I have 1 recap

    Examples:
      | what I do                                |
      | I open the Recaps page                   |
      | I press "Dismiss" on the recap's message |
      | my next stream starts                    |
