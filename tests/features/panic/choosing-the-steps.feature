Feature: Panic does the steps I chose

  Background:
    Given I am signed in to Twitch
    And OBS has the scenes:
      | scene         | sources         |
      | Gameplay      | Mic/Aux, Webcam |
      | Be right back |                 |
    And the scene on air is "Gameplay"

  @core @panic/own-steps-done
  Scenario: Steps of my own are done with the others, and undone with them
    Given I am live
    And the filter "Blur" on "Webcam" is off
    And I have the timed message "Follow me", with:
      | what                                                      | is        |
      | Message                                                   | Follow me |
      | Posts every                                               | 10        |
      | Only after                                                | 0         |
      | Also post when the stream starts, whatever the chat lines | off       |
    And panic has these steps of my own:
      | step                  | for            |
      | Emote-only chat       |                |
      | Subscribers-only chat |                |
      | Pause timed messages  |                |
      | Mute an OBS source    | Mic/Aux        |
      | Turn on an OBS filter | Blur on Webcam |
    When I set off panic
    And 10 minutes pass
    Then nothing is said in chat
    And in my chat, "Emote-only" is on
    And in my chat, "Subscribers-only" is on
    And the source "Mic/Aux" is muted in OBS
    And the filter "Blur" on "Webcam" is on
    When I undo panic
    And 10 minutes pass
    Then ShowSteward says "Follow me" in chat
    And in my chat, "Emote-only" is off
    And in my chat, "Subscribers-only" is off
    And the source "Mic/Aux" isn't muted in OBS
    And the filter "Blur" on "Webcam" is off

  @core @panic/choices-kept @panic/button-hidden-still-works
  Scenario: What I chose is kept over a restart, and is what panic does
    Given "Show the panic button" is off
    And "Turn on shield mode" is off
    And "Pressing the hotkey" is set to "Once"
    And panic has these steps of my own:
      | step                   | for         |
      | Send a message in chat | Short break |
    When ShowSteward restarts
    Then "Show the panic button" is off
    When I press the hotkey for "Set off the panic button"
    Then panic is on
    And ShowSteward says "Short break" in chat
    And in my chat, "Shield mode" is off
    And 6 of 6 steps of panic are done

  @core @panic/follow-age
  Scenario Outline: How long somebody must have followed me to chat
    Given "Followers-only chat" is set to "<age>"
    When I set off panic
    Then only people who have followed me for <how long> can chat

    Examples:
      | age            | how long   |
      | Any follow age | 0 minutes  |
      | 10 minutes     | 10 minutes |
      | 30 minutes     | 30 minutes |
      | 1 day          | 1 day      |
      | 1 week         | 7 days     |
      | 1 month        | 30 days    |
