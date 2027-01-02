Feature: Choosing what plays an animation

  Background:
    Given the theme "Marquee" is on stream

  @screen @29/use-animation-choices @29/tick-follow-replaces
  Scenario: Tick what should play it
    Given I made the channel reward "Dance" on Twitch itself
    And I have the animation "Party parrot", with:
      | what      | is    |
      | Made with | Video |
    And I have the folder "Base animations" open
    When I press "Use this animation for…" on "Confetti burst"
    Then the page says:
      | words                 |
      | Alerts in Marquee     |
      | Commands              |
      | Channel point rewards |
      | Nothing changed yet.  |
    And these say:
      | what   | says                                                                                                       |
      | Follow | Plays Marquee · Follow                                                                                     |
      | Dance  | Made on Twitch or in another app. ShowSteward can play an animation for it, but can't change or refund it. |
    When I turn on "Follow"
    Then "Follow" says "Instead of Marquee · Follow"
    And the page says "1 change."
    When I turn off "Follow"
    Then "Follow" says "Plays Marquee · Follow"
    And the page says "Nothing changed yet."
    And I can't press "Save"
    When I press "Cancel"
    And I choose "Use this animation for…" in the menu of "Party parrot"
    And I turn on "Cheer"
    Then "Cheer" says "This animation doesn't show the amount and message."

  @screen @animations/told-what-it-goes-back-to
  Scenario: Untick what should stop playing it
    Given these play the animation "Confetti burst":
      | what                              |
      | Follow                            |
      | !party, which replies in chat     |
      | !boom, which says nothing in chat |
      | the reward "Dance"                |
    When I open the theme "Marquee"
    And I choose "Alerts"
    Then the page says:
      | words             |
      | Your pick         |
      | Use Marquee's own |
    When I open the folder "Base animations"
    And I press "Use this animation for…" on "Confetti burst"
    Then I can't press "!boom", as "It only plays this animation, so it needs a reply before the animation can come off."
    When I turn off "Follow"
    And I turn off "!party"
    And I turn off "Dance"
    Then these say:
      | what   | says                          |
      | Follow | Goes back to Marquee · Follow |
      | !party | Will only reply in chat       |
      | Dance  | Will play no animation        |
    And the page says "3 changes."
    When I press "Save"
    Then I am told "Confetti burst doesn't play there any more."
    And "Used by" says "!boom"

  @screen @animations/hide-it-beside-test-first
  Scenario: Test one of my own that stays
    Given my overlay is open in OBS
    And I have the animation "My name bar"
    And I have the folder "Base animations" open
    When I press "Export, rename or delete…" on "My name bar"
    Then I can press:
      | button                  |
      | Use this animation for… |
      | Export…                 |
      | Rename…                 |
      | Move to…                |
      | Delete…                 |
    When I choose "Use this animation for…"
    And I turn on "Follow"
    And I press "Test first"
    Then I am told 'Test of "My name bar" sent to your overlay as follow would play it. It stays on screen until you hide it. Nothing was sent to Twitch.'
    And I can press "Hide it"

  @core @29/test-first-in-obs @29/saved-to-follow
  Scenario: I test it for Follow first, and then choose it
    When I test the animation "Confetti burst" for "Follow"
    Then the animation "Confetti burst" plays
    And nothing is sent to Twitch
    And "Follow" plays the animation "Marquee · Follow"
    When I choose the animation "Confetti burst" for "Follow"
    And Kettle_Kat follows me
    Then the animation "Confetti burst" plays
    And the animation "Confetti burst" has:
      | what    | is           |
      | Used by | Follow alert |
    When all the alerts have played
    And I send a test follow
    Then the animation "Confetti burst" plays

  @core @29/follow-plays-confetti
  Scenario: My pick for Follow plays in the theme I made it in
    When I choose the animation "Confetti burst" for "Follow"
    And I put the theme "Cosy" on stream
    And Rookwood follows me
    Then the animation "Cosy · Follow" plays
    When all the alerts have played
    And I put the theme "Marquee" on stream
    And NewHere follows me
    Then the animation "Confetti burst" plays

  @core @29/follow-back-to-marquee
  Scenario: Follow goes back to its theme's own animation
    Given I have the animation "Party"
    When I choose the animation "Party" for "Follow"
    And I take the animation "Party" off "Follow"
    And Kettle_Kat follows me
    Then the animation "Marquee · Follow" plays
    When all the alerts have played
    And I choose the animation "Party" for "Follow"
    And I delete the animation "Party"
    And Rookwood follows me
    Then the animation "Marquee · Follow" plays

  @core @29/lower-third-tested
  Scenario: Hide one that stays after its test
    Given my overlay is open in OBS
    And I have the animation "My name bar"
    When I test the animation "My name bar" for "Follow"
    Then on stream, "My name bar" is showing
    When I hide the animation "My name bar"
    Then the animation "My name bar" plays its way out
    And on stream, "My name bar" isn't showing

  @core @animations/outside-reward-plays-it
  Scenario: A reward I made on Twitch itself plays the animation I gave it
    Given I made the channel reward "Dance" on Twitch itself
    When I choose the animation "Confetti burst" for "Dance"
    And Rookwood redeems "Dance"
    Then the animation "Confetti burst" plays
    And nothing is sent to Twitch

  @screen @animations/rewards-when-twitch-cant-be-reached
  Scenario: Twitch can't be reached
    Given Twitch can't be reached
    And I have the command "!party"
    And I have the folder "Base animations" open
    When I press "Use this animation for…" on "Confetti burst"
    Then "Channel point rewards" says why my rewards aren't there
    And I can press "Follow"
    And I can press "!party"

  @by-hand @to-build @29/reward-made-on-twitch
  Scenario: With my real channel
    Given I am signed in to Twitch
    And I made the channel reward "Dance" on Twitch itself
    When I choose the animation "Confetti burst" for "Dance"
    And I redeem "Dance" on my channel
    Then the animation "Confetti burst" plays
