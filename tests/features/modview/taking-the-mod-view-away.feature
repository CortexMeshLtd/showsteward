Feature: Taking the mod view away

  Background:
    Given ModMina is "Trusted" in my mod view
    And ModMina opened my mod view
    And I have the wheel "Forfeits"

  @journey @83/take-away
  Scenario: Taking it away while her page is open
    When I open the Mod view page
    And I press "Take away" on "ModMina"
    Then ModMina is told "Your access has been taken away"
    And the page says "ModMina's access taken away"

  @core @modview/taken-away-stays-out @modview/undo-still-there-after-taking-away @83/not-let-in
  Scenario: Once it is taken away she stays out until I say so, and I can still undo what she did
    Given ModMina did this in my mod view:
      | what       | with     |
      | Switch off | Forfeits |
    When I take the mod view away from ModMina
    And ModMina signs in to my mod view
    Then ModMina is turned away
    When I undo "ModMina switched the wheel Forfeits off"
    Then the wheel "Forfeits" is on
    When I turn on the mod view for ModMina
    And ModMina signs in to my mod view
    Then ModMina is let in
    When ModOtto, who is "Not chosen", signs in to my mod view
    Then ModOtto is turned away
    When Kettle_Kat signs in to my mod view
    Then Kettle_Kat is turned away

  @core @83/cut-off-within-moments @83/mod-removed-on-twitch @modview/made-a-mod-again
  Scenario: Somebody I removed as a moderator on Twitch, and made a moderator again
    When Twitch tells ShowSteward that ModMina is no longer my moderator
    Then ModMina is cut off at once, as no longer a mod
    When I make ModMina a moderator on Twitch
    And I read the list of my moderators again
    Then ModMina is "Not chosen" in my mod view
    When I turn on the mod view for ModMina
    And ModMina signs in to my mod view
    Then ModMina is let in
    When I remove ModMina as a moderator on Twitch, and Twitch tells ShowSteward nothing
    And I read the list of my moderators again
    Then ModMina is cut off at once, as no longer a mod
    And ModMina isn't switched on in my mod view

  @core @83/switched-off-closes-pages @modview/taken-away-while-out-of-touch
  Scenario: Taking it away while out of touch with the relay, and switching the whole mod view off
    Given ModOtto is "Trusted" in my mod view
    And ModOtto opened my mod view
    When the relay can't be reached
    And I take the mod view away from ModMina
    And ModMina does this in my mod view:
      | what       | with     |
      | Switch off | Forfeits |
    And the relay can be reached again
    Then ModMina is cut off
    And the wheel "Forfeits" is on
    When I turn on the mod view for ModMina
    And ModMina signs in to my mod view
    And I turn off "Mod view"
    Then ModMina is cut off
    And ModOtto is cut off
    When ModMina signs in to my mod view
    And ModOtto signs in to my mod view
    Then ModMina is turned away
    And ModOtto is turned away

  @screen @modview/her-page-says-why
  Scenario Outline: What her page says
    Given I am on the Mod view page
    When <what happens>
    Then ModMina is told "<words>"
    And ModMina can't see anything of my channel

    Examples:
      | what happens                             | words                           |
      | I take the mod view away from ModMina    | Your access has been taken away |
      | I turn off "Mod view"                    | Your access has been taken away |
      | Twitch no longer lists ModMina as my mod | You're no longer a mod there    |

  @screen @modview/told-she-is-no-longer-a-mod
  Scenario: What my page says about somebody Twitch no longer lists
    When Twitch no longer lists ModMina as my mod
    And I open the Mod view page
    Then the page says "ModMina isn't a mod on Twitch any more"
    And "ModMina" is grey, and says "Goes at the next start"
