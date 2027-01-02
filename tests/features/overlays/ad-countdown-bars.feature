Feature: Count down to an ad and through it on stream

  @screen @overlays/ad-templates-offered
  Scenario Outline: Start from a template for ads, and test it before it is saved
    Given I am on the Automation page
    When I press "Start from a template"
    And I choose "<template>"
    Then the page says "<starts>"
    And the page says "<animation>"
    When I press "Test this rule"
    Then I am asked "Save <template> first?"
    When I answer "Keep editing"
    Then ShowSteward isn't asked to do anything
    When I press "Test this rule"
    And I answer "Save and test"
    Then ShowSteward is asked to "Save a rule", with:
      | what | is         |
      | Name | <template> |
    And ShowSteward is asked to "Test a rule", with:
      | what | is         |
      | Name | <template> |

    Examples:
      | template                     | starts                         | animation   |
      | Warn that an ad is starting  | An ad break is 10 seconds away | Ad starting |
      | Count down while an ad plays | An ad break starts             | Ad playing  |

  @screen @real-overlay @32e/ad-warning-template @32e/ad-countdown-template
  Scenario Outline: Test both bars for ads on the overlay
    Given my overlay is open in OBS
    And I have these rules:
      | name       | from the template |
      | <template> | <template>        |
    When I test the rule "<template>" and watch my stream
    Then on stream, "<bar>" flies in from the right
    And viewers see "<first words>"
    And on stream, "<bar>" counts down each second
    When the countdown of "<bar>" is over
    Then viewers don't see "<bar>"
    And viewers hear nothing

    Examples:
      | template                     | bar         | first words    |
      | Warn that an ad is starting  | Ad starting | Ad starting in |
      | Count down while an ad plays | Ad playing  | Ad playing     |

  @core @overlays/both-ad-bars-for-one-ad
  Scenario Outline: The warning gives way to the countdown, on time or when Twitch starts the ad early
    Given I am live
    And I have these rules:
      | name                         | from the template            |
      | Warn that an ad is starting  | Warn that an ad is starting  |
      | Count down while an ad plays | Count down while an ad plays |
    And Twitch plans an ad break of 90 seconds in 300 seconds
    When 290 seconds pass
    Then viewers see "Ad starting in 10 seconds"
    When <wait> seconds pass
    And an ad break of 90 seconds starts
    And 1 second passes
    Then viewers don't see "Ad starting"
    And viewers see "Ad playing"
    And on stream, "Ad starting" and "Ad playing" were never there together
    When 89 seconds pass
    Then viewers don't see "Ad playing"

    Examples:
      | wait |
      | 10   |
      | 8    |

  @core @overlays/ad-bar-taken-off-early
  Scenario: Another rule takes the ad bar off early
    Given I am live
    And I have these rules:
      | name                         | from the template            | step                                     |
      | Count down while an ad plays | Count down while an ad plays |                                          |
      | Enough                       |                              | Hide an animation that stays: Ad playing |
    When an ad break of 90 seconds starts
    And 30 seconds pass
    Then viewers see "Ad playing"
    When the rule "Enough" runs
    Then viewers don't see "Ad playing"
    When 59 seconds pass
    Then viewers don't see "Ad playing"

  @core @overlays/ad-bar-too-late
  Scenario: A countdown whose time is up before its turn is not played
    Given I am live
    And I have these rules:
      | name                        | from the template           |
      | Warn that an ad is starting | Warn that an ad is starting |
    And I have the animation "Long intro", with:
      | what   | is         |
      | Length | 20 seconds |
    And Twitch plans an ad break of 90 seconds in 15 seconds
    When the animation "Long intro" plays
    And 10 seconds pass
    Then viewers see "Long intro"
    And viewers don't see "Ad starting"
    When 5 seconds pass
    And an ad break of 90 seconds starts
    And 5 seconds pass
    Then viewers don't see "Long intro"
    And viewers don't see "Ad starting"

  @by-hand @to-build @32e/real-ad-both-templates @32e/real-ad-end
  Scenario: Both bars at a real ad, and a rule when it is over
    Given I am live
    And my channel is an Affiliate
    And I have these rules:
      | name                         | when it runs     | does                 |
      | Warn that an ad is starting  |                  | as its template does |
      | Count down while an ad plays |                  | as its template does |
      | After ads                    | An ad break ends | Say "We're back!"    |
    When a scheduled ad is 10 seconds away
    Then viewers see "Ad starting in 10 seconds"
    When the ad starts
    Then viewers don't see "Ad starting"
    And viewers see "Ad playing"
    And nothing is said in chat
    When the ad break ends
    Then viewers don't see "Ad playing"
    And ShowSteward says "We're back!" in chat
