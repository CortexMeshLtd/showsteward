Feature: Letting another app press ShowSteward's buttons

  @screen @decks/make-a-key @decks/key-needs-a-name
  Scenario: Making a key for an app
    Given I am on the Decks page
    When I press "Add a key for an app"
    And I press "Make the key"
    Then I am told "Give it a name, such as Companion."
    And ShowSteward isn't asked to do anything
    When I type "Companion" in "Name"
    And I press "Make the key"
    Then the page shows the key
    And the page says "Paste this into the app now. ShowSteward shows it only once; if it is lost, revoke it and add another."
    When I press "Copy"
    Then I am told "Copied"
    And I have copied the key
    When I press "Done"
    Then the page says "Other apps on this PC · 1"

  @core @decks/a-key-for-an-app-works @decks/keys-after-a-restart @decks/wrong-keys-never-lock-me-out
  Scenario: An app's key goes on working, after a restart and while somebody guesses
    Given I made the key "Companion", which may "Look, Control"
    When "Companion" asks to "Pause alerts"
    Then alerts are paused
    When ShowSteward restarts
    And "Companion" asks to "Pause alerts"
    Then alerts are paused
    When I let alerts play again
    And another program on my PC keeps trying wrong keys
    And "Companion" asks to "Pause alerts"
    Then alerts are paused

  @core @decks/what-a-key-may-do @decks/app-without-a-key @decks/app-key-only-on-this-pc @decks/only-my-pc-gets-in
  Scenario Outline: Only a key of mine gets in, on this PC, for what I ticked
    Given I made the key "Companion", which may "Look, Control"
    And I made the key "Overlay tool", which may "Look"
    And I made the key "Old app", which may "Look, Control"
    And I revoked the key "Old app"
    And my phone is paired
    And "Night Drive" is playing
    When "<who>" asks to "<what>"
    Then "<who>" is told "<answer>"
    And alerts are <alerts>
    And in my chat, "Shield mode" is off

    Examples:
      | who                                            | what                | answer                                                                     | alerts  |
      | Overlay tool                                   | see what is playing | Night Drive                                                                | playing |
      | Overlay tool                                   | Pause alerts        | This key may not control the stream.                                       | playing |
      | Companion                                      | Pause alerts        | Alerts paused                                                              | paused  |
      | Companion                                      | Turn on shield mode | This key may not moderate.                                                 | playing |
      | Old app                                        | Pause alerts        | Add the key ShowSteward gave this app or device as a Bearer token.         | playing |
      | an app with no key                             | Pause alerts        | Add the key ShowSteward gave this app or device as a Bearer token.         | playing |
      | an app with a wrong key                        | Pause alerts        | Add the key ShowSteward gave this app or device as a Bearer token.         | playing |
      | another computer on my Wi-Fi with no key       | Pause alerts        | Add the key ShowSteward gave this app or device as a Bearer token.         | playing |
      | another computer on my Wi-Fi with my app's key | Pause alerts        | This key works only on this PC. Pair the device to use it on your network. | playing |
      | a website open in a browser on my PC           | Pause alerts        | Requests from other web pages are not accepted.                            | playing |
