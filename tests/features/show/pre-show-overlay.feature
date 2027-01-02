Feature: The pre-show check makes sure my alerts will show

  Background:
    Given OBS has the scenes:
      | scene         | sources                      |
      | Starting soon | ShowSteward Overlay, Mic/Aux |
      | Chat          | ShowSteward Overlay, Mic/Aux |
      | Ending        | ShowSteward Overlay, Mic/Aux |
    And my show "Friday" has the parts:
      | part          | scene         |
      | Starting soon | Starting soon |
      | Chat          | Chat          |
      | Ending        | Ending        |

  @core @53/overlay-and-alerts
  Scenario Outline: Each thing in the way of my alerts has a line and a button of its own
    Given <what is wrong>
    When I run the pre-show check
    Then the pre-show check says:
      | line   | button   |
      | <line> | <button> |

    Examples:
      | what is wrong                                                  | line                         | button        |
      | the source "ShowSteward Overlay" is deleted in OBS             | The overlay isn't in OBS     | Put it right  |
      | the source "ShowSteward Overlay" is hidden in the scene "Chat" | The overlay is hidden in OBS | Look again    |
      | OBS has stopped the page of "ShowSteward Overlay"              | The overlay isn't answering  | Load it again |
      | I have hidden the whole overlay                                | The overlay is hidden        | Show it       |

  @core @show/check-buttons-put-it-right
  Scenario Outline: Alerts that wait play once I press the button
    Given <what is wrong>
    And Kettle_Kat followed me
    When I run the pre-show check
    Then the pre-show check says:
      | line   | button   |
      | <line> | <button> |
    When I press "<button>"
    Then the pre-show check doesn't say "<line>"
    And Kettle_Kat's follow alert plays
    And viewers can hear the alert

    Examples:
      | what is wrong     | line              | button        |
      | alerts are paused | Alerts are paused | Resume        |
      | alerts are held   | Alerts are held   | Let them play |

  @core @show/muted-alerts-are-heard-again
  Scenario Outline: The next alert is heard once I press the button
    Given <what is wrong>
    When I run the pre-show check
    Then the pre-show check says:
      | line   | button   |
      | <line> | <button> |
    When I press "<button>"
    And Rookwood follows me
    Then the pre-show check doesn't say "<line>"
    And the source "ShowSteward Overlay" isn't muted in OBS
    And viewers can hear the alert

    Examples:
      | what is wrong                                    | line                        | button  |
      | the source "ShowSteward Overlay" is muted in OBS | The overlay is muted in OBS | Unmute  |
      | alert sounds are muted                           | Alert sounds are muted      | Turn on |

  @core @show/overlay-missing-in-one-scene
  Scenario: The scene that lacks the overlay is named, and only that one gets it
    Given the source "ShowSteward Overlay" was taken out of the scene "Ending" in OBS
    When I run the pre-show check
    Then the pre-show check says:
      | line                                          | why                         | button       |
      | The overlay isn't in every scene of this show | Alerts don't show in Ending | Put it there |
    When I press "Put it there"
    Then the scene "Ending" has "ShowSteward Overlay"
    And nothing else changes in OBS

  @core @show/overlay-missing-in-several-scenes
  Scenario: Several scenes that lack the overlay get it in one press
    Given everything the pre-show check looks at is fine
    And the source "ShowSteward Overlay" was taken out of the scene "Chat" in OBS
    And the source "ShowSteward Overlay" was taken out of the scene "Ending" in OBS
    When I run the pre-show check
    Then the pre-show check says:
      | line                                          | why                                  | button         |
      | The overlay isn't in every scene of this show | Alerts don't show in Chat and Ending | Put it in them |
    When I press "Put it in them"
    Then the scene "Chat" has "ShowSteward Overlay"
    And the scene "Ending" has "ShowSteward Overlay"
    And nothing else changes in OBS
    And the pre-show check says "You are ready"

  @core @show/overlay-left-out-on-purpose @show/overlay-goes-again-later
  Scenario: A scene I leave without it on purpose is asked about once, until I put it in and take it out again
    Given everything the pre-show check looks at is fine
    And the source "ShowSteward Overlay" was taken out of the scene "Ending" in OBS
    When I press "Start show"
    Then I am asked "Not quite ready"
    When I answer "Start anyway"
    And I press "End show"
    And I answer "End show"
    And I press "Start show"
    Then I am not asked anything
    And the pre-show check names "Ending" among what is fine
    When I add "ShowSteward Overlay" to the scene "Ending" in OBS
    And I run the pre-show check
    And I take "ShowSteward Overlay" out of the scene "Ending" in OBS
    And I run the pre-show check
    Then the pre-show check says "Alerts don't show in Ending"

  @core @show/scenes-the-show-never-uses
  Scenario Outline: Scenes my show never uses don't matter
    Given everything the pre-show check looks at is fine
    And OBS also has the scene "Testing", where the overlay is "<how>"
    When I run the pre-show check
    Then the pre-show check says "You are ready"
    And the pre-show check says nothing about "Testing"

    Examples:
      | how       |
      | not there |
      | hidden    |
