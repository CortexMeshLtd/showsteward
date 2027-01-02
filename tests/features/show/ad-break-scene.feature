Feature: What happens on stream while ads play

  Rule: Setting it up

    @screen @56/ad-breaks-card @56/ad-breaks-row-links
    Scenario: Ad breaks are set up in one row, and folded it says how
      Given OBS has the scenes:
        | scene    |
        | Gameplay |
        | BRB      |
      When I open the Warnings page
      Then "Ad breaks" says "Tells you 1 minute before. Doesn't switch scene."
      When I open "Ad breaks"
      And I turn on "Switch scene while ads play"
      And I choose "BRB" for "The scene for ads"
      And I choose "Gameplay" for "Add a scene to switch from"
      And I choose "2 minutes before" for "Tell you before"
      And I go to another page and come back
      Then "Ad breaks" says "Tells you 2 minutes before. Switches to BRB."
      And the page has no "Save"
      When I open "Ad breaks"
      Then my settings are:
        | setting                     | is               |
        | Switch scene while ads play | on               |
        | The scene for ads           | BRB              |
        | Only when you are on        | Gameplay         |
        | Tell you before             | 2 minutes before |
      When the scene "BRB" is deleted in OBS
      And I press "Ad breaks"
      Then "Ad breaks" says 'Tells you 2 minutes before. Can\'t switch: there is no "BRB" in OBS now.'

    @screen @show/told-before-an-ad
    Scenario Outline: I am told as long before an ad as I chose, with a snooze when I have one
      Given I am live
      And "Tell you before" is set to "<chosen> before"
      And my ads on Twitch are:
        | what         | is        |
        | Length       | 1 min 30  |
        | Snoozes left | <snoozes> |
      When my next ad is <chosen> away
      Then the dashboard says "<words>"
      And the dashboard says "90 seconds, scheduled by Twitch."
      And I can press "<button>"

      Examples:
        | chosen     | words                      | snoozes | button       |
        | 2 minutes  | An ad starts in 2 minutes  | 1       | Snooze 5 min |
        | 1 minute   | An ad starts in 1 minute   | 1       | Snooze 5 min |
        | 1 minute   | An ad starts in 1 minute   | 0       | Dismiss      |
        | 30 seconds | An ad starts in 30 seconds | 1       | Snooze 5 min |

    @screen @show/snooze-from-the-warning
    Scenario: Snooze in the warning about an ad snoozes it
      Given I am live
      And "Tell you before" is set to "1 minute before"
      And my ads on Twitch are:
        | what         | is       |
        | Length       | 1 min 30 |
        | Snoozes left | 1        |
      When my next ad is 1 minute away
      And I press "Snooze 5 min"
      Then I am told "Next ad snoozed by 5 minutes"
      And the dashboard doesn't say "An ad starts"

  Rule: While they play

    @core @56/real-ad-switches-scene
    Scenario: OBS goes to my ad scene and back by itself, and still does after a restart
      Given I am live
      And the scene on air is "Gameplay"
      And my settings are:
        | setting                     | is               |
        | Switch scene while ads play | on               |
        | The scene for ads           | BRB              |
        | Only when you are on        | Gameplay         |
        | Tell you before             | 2 minutes before |
      When an ad break of 90 seconds starts
      Then the scene on air is "BRB"
      When I press "Go back now"
      Then the scene on air is "Gameplay"
      When the ad break ends
      And ShowSteward restarts
      Then the scene on air is "Gameplay"
      And my settings are:
        | setting                     | is               |
        | Switch scene while ads play | on               |
        | The scene for ads           | BRB              |
        | Only when you are on        | Gameplay         |
        | Tell you before             | 2 minutes before |
      When an ad break of 90 seconds starts
      Then the scene on air is "BRB"
      When the ad break ends
      Then the scene on air is "Gameplay"

    @core @show/ads-leave-other-scenes-alone
    Scenario Outline: The scene only switches from where I said
    Given I am live
    And OBS is connected
      And while ads play, OBS goes to the scene "BRB"
      And "Only when you are on" is set to "<these>"
      When I switch to the scene "<scene>"
      And an ad break of 90 seconds starts
      Then the scene on air is "<then>"

      Examples:
        | these    | scene         | then          |
        | Gameplay | Gameplay      | BRB           |
        | Gameplay | Just chatting | Just chatting |
        |          | Just chatting | BRB           |
        |          | Starting soon | Starting soon |
        |          | Ending        | Ending        |

    @core @show/scene-i-change-during-ads
    Scenario: Where I am after the ads, when something happened in the middle
      Given I am live
      And the scene on air is "Gameplay"
      And while ads play, OBS goes to the scene "BRB"
      When an ad break of 90 seconds starts
      And I switch to the scene "Just chatting"
      And the ad break ends
      Then the scene on air is "Just chatting"
      When I switch to the scene "Gameplay"
      And an ad break of 90 seconds starts
      And ShowSteward restarts
      And the ad break ends
      Then the scene on air is "Gameplay"

    @core @show/obs-closes-during-ads
    Scenario: OBS closes while ads play
      Given I am live
      And the scene on air is "Gameplay"
      And while ads play, OBS goes to the scene "BRB"
      When an ad break of 90 seconds starts
      And OBS closes
      And the ad break ends
      Then I am told 'Still on "BRB" after the ads'
      And "Go back now" is offered
      When OBS opens
      Then the scene on air is "Gameplay"

    @core @show/panic-during-ads
    Scenario: Ads never undo Panic
      Given I am live
      And the scene on air is "Gameplay"
      And while ads play, OBS goes to the scene "BRB"
      And my panic button switches to the scene "Technical difficulties"
      When an ad break of 90 seconds starts
      And I set off panic
      Then the scene on air is "Technical difficulties"
      When the ad break ends
      Then the scene on air is "Technical difficulties"
      When an ad break of 90 seconds starts
      Then the scene on air is "Technical difficulties"

    @core @show/ad-scene-is-gone
    Scenario: When the ad scene is gone from OBS, I am told
      Given I am live
      And the scene on air is "Gameplay"
      And while ads play, OBS goes to the scene "BRB"
      When the scene "BRB" is deleted in OBS
      And an ad break of 90 seconds starts
      Then I am told "The scene didn't change for the ads"
      And the scene on air is "Gameplay"

    @screen @show/ads-are-playing-line
    Scenario: While ads play, the dashboard says for how long, or that the scene didn't change
      Given I am live
      And the scene on air is "Gameplay"
      And while ads play, OBS goes to the scene "BRB"
      When an ad break of 90 seconds starts
      And 18 seconds pass
      Then the dashboard says "Ads are playing, 1:12 left"
      And the dashboard says 'Viewers see "BRB". You go back to Gameplay by yourself.'
      And I can press "Go back now"
      When the ad break ends
      And the scene "BRB" is deleted in OBS
      And an ad break of 90 seconds starts
      Then the dashboard says "The scene didn't change for the ads"
      When I press "Choose a scene"
      Then the Studio is open at "Warnings, Ad breaks"

  @by-hand @to-build @56/tell-you-before @show/real-ad-break
  Scenario: A real ad, from the first warning to the end
    Given I am live on "Gameplay", on a channel where Twitch plans the ads
    And ad breaks switch to "BRB"
    When a planned ad is as far away as I chose under "Tell you before"
    Then the dashboard says it is coming
    When I snooze it
    Then Twitch shows it 5 minutes later than it was
    When I run a 30-second ad
    Then viewers see it, and OBS shows "BRB" until it ends, and then "Gameplay"
    When I leave the planned ad alone
    Then it starts when the dashboard said, and OBS goes to "BRB" and back
